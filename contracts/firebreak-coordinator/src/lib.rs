#![no_std]

use firebreak_sdk::{
    AssetConfig, AssetKind, FirebreakError, HealthInfo, PodStatus, PositionInfo, PriceSource,
    Sep40Asset, Sep40PriceData,
};
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address, Bytes,
    BytesN, ContractExecutable, ContractExecutableRef, Env, IntoVal, MuxedAddress, String, Symbol,
    Val,
};

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    CashAsset,
    FleetTag,
    MlDsaPubKey,
    UpgradeNonce,
    NextLoanId,
    FirstLossDeficit,
    Asset(Address),
    Liquidator(Address),
    Position(u64),
    LastPrice(Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CachedPrice {
    pub price: i128,
    pub decimals: u32,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PodFrozen {
    #[topic]
    pub loan_id: u64,
    #[topic]
    pub asset: Address,
    pub owner: Address,
    pub pod: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ClawbackAttributed {
    #[topic]
    pub loan_id: u64,
    #[topic]
    pub asset: Address,
    pub owner: Address,
    pub pod: Address,
    pub shortfall: i128,
    pub total_clawed_back: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PositionLiquidated {
    #[topic]
    pub loan_id: u64,
    #[topic]
    pub asset: Address,
    pub liquidator: Address,
    pub seized: i128,
    pub deficit: i128,
}

const MAX_BPS: u32 = 10_000;
const PAR_DECIMALS: u32 = 7;
const PAR_PRICE: i128 = 10_000_000;
const ML_DSA_CONTEXT: &[u8] = b"FIREBREAK_FLEET_UPGRADE_V1";

#[contract]
pub struct FirebreakCoordinator;

#[contractimpl]
impl FirebreakCoordinator {
    /// Initialize the multi-asset Coordinator with:
    /// - `admin`: authorized protocol operator (authorizes pods, registers assets/liquidators)
    /// - `cash_asset`: unrestricted settlement token pooled in this contract (`tUSDC`)
    /// - `pod_wasm_v1`: uploaded Wasm hash of `firebreak-pod` v1
    /// - `fleet_tag`: CAP-85 `ExternalRef` tag name shared by non-pinned pods
    /// - `ml_dsa_pk`: 1,312-byte CAP-87 ML-DSA-44 public key required to upgrade the fleet tag
    pub fn initialize(
        env: Env,
        admin: Address,
        cash_asset: Address,
        pod_wasm_v1: BytesN<32>,
        fleet_tag: String,
        ml_dsa_pk: BytesN<1312>,
    ) -> Result<(), FirebreakError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(FirebreakError::AlreadyInitialized);
        }

        env.executable_refs().set(&fleet_tag, &pod_wasm_v1);

        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::CashAsset, &cash_asset);
        env.storage().instance().set(&DataKey::FleetTag, &fleet_tag);
        env.storage()
            .instance()
            .set(&DataKey::MlDsaPubKey, &ml_dsa_pk);
        env.storage().instance().set(&DataKey::UpgradeNonce, &0_u64);
        env.storage().instance().set(&DataKey::NextLoanId, &1_u64);
        env.storage()
            .instance()
            .set(&DataKey::FirstLossDeficit, &0_i128);
        Ok(())
    }

    /// Register a regulated collateral asset (classic `Sac` or OpenZeppelin `OzRwa`)
    /// with either `FixedPar` or live `Sep40` oracle pricing.
    pub fn register_asset(
        env: Env,
        asset: Address,
        symbol: Symbol,
        ltv_bps: u32,
        liquidation_ltv_bps: u32,
        asset_kind: AssetKind,
        price_source: PriceSource,
    ) -> Result<(), FirebreakError> {
        Self::require_admin(&env)?;
        if ltv_bps == 0 || ltv_bps > liquidation_ltv_bps || liquidation_ltv_bps > MAX_BPS {
            return Err(FirebreakError::InvalidLtv);
        }
        let cfg = AssetConfig {
            asset: asset.clone(),
            symbol,
            ltv_bps,
            liquidation_ltv_bps,
            asset_kind,
            price_source,
            active: true,
        };
        env.storage().persistent().set(&DataKey::Asset(asset), &cfg);
        Ok(())
    }

    pub fn register_liquidator(env: Env, liquidator: Address) -> Result<(), FirebreakError> {
        Self::require_admin(&env)?;
        env.storage()
            .persistent()
            .set(&DataKey::Liquidator(liquidator), &true);
        Ok(())
    }

    /// Deploy a segregated CAP-85 `ExternalRef` custody pod for `(owner, asset)`.
    /// Starts in `PodStatus::PendingApproval` until issuer authorization is granted.
    pub fn create_pod(
        env: Env,
        owner: Address,
        asset: Address,
    ) -> Result<(u64, Address), FirebreakError> {
        if !env.storage().instance().has(&DataKey::Admin) {
            return Err(FirebreakError::NotInitialized);
        }
        let cfg: AssetConfig = env
            .storage()
            .persistent()
            .get(&DataKey::Asset(asset.clone()))
            .ok_or(FirebreakError::AssetNotRegistered)?;
        if !cfg.active {
            return Err(FirebreakError::AssetNotRegistered);
        }

        let loan_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextLoanId)
            .unwrap_or(1);
        env.storage()
            .instance()
            .set(&DataKey::NextLoanId, &(loan_id + 1));

        let fleet_tag: String = env
            .storage()
            .instance()
            .get(&DataKey::FleetTag)
            .ok_or(FirebreakError::NotInitialized)?;

        let mut salt_input = Bytes::new(&env);
        salt_input.append(&owner.clone().to_xdr(&env));
        salt_input.append(&asset.clone().to_xdr(&env));
        salt_input.append(&Bytes::from_array(&env, &loan_id.to_be_bytes()));
        let salt: BytesN<32> = env.crypto().sha256(&salt_input).into();

        let pod = env.deployer().with_current_contract(salt).deploy_contract(
            ContractExecutable::ExternalRef(ContractExecutableRef {
                owner: env.current_contract_address(),
                tag: fleet_tag,
            }),
            (env.current_contract_address(), owner.clone(), asset.clone()),
        );

        let info = PositionInfo {
            loan_id,
            owner,
            asset,
            pod: pod.clone(),
            status: PodStatus::PendingApproval,
            recorded_collateral: 0,
            clawed_back: 0,
            debt: 0,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);

        Ok((loan_id, pod))
    }

    /// Issuer/admin approves the pod after compliance checks (e.g. trustline/KYC authorization).
    pub fn authorize_pod(env: Env, loan_id: u64) -> Result<(), FirebreakError> {
        Self::require_admin(&env)?;
        let mut info = Self::load_position(&env, loan_id)?;
        if info.status == PodStatus::Quarantined {
            return Err(FirebreakError::PodQuarantined);
        }
        info.status = PodStatus::Active;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);
        Ok(())
    }

    /// Deposit regulated collateral into the borrower's dedicated pod.
    /// Runs `reconcile_inner` first so freezes, partial freezes, KYC revocations, or clawbacks
    /// quarantine immediately. Explicitly rejects `PendingApproval` (`#5`) and `Quarantined` (`#4`).
    pub fn deposit(
        env: Env,
        owner: Address,
        loan_id: u64,
        amount: i128,
    ) -> Result<(), FirebreakError> {
        owner.require_auth();
        if amount <= 0 {
            return Err(FirebreakError::InvalidAmount);
        }
        let mut info = Self::load_position(&env, loan_id)?;
        if info.owner != owner {
            return Err(FirebreakError::Unauthorized);
        }

        let _ = Self::reconcile_inner(&env, &mut info);
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);

        match info.status {
            PodStatus::PendingApproval => return Err(FirebreakError::PodNotAuthorized),
            PodStatus::Quarantined => return Err(FirebreakError::PodQuarantined),
            PodStatus::Active => {}
        }

        token::Client::new(&env, &info.asset).transfer(&owner, &info.pod, &amount);
        info.recorded_collateral += amount;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);
        Ok(())
    }

    /// Borrow unrestricted `tUSDC` against the borrower's active pod collateral.
    /// Fails closed with `StaleOraclePrice (#15)` or `InvalidOraclePrice (#16)` on bad SEP-40 quotes.
    pub fn borrow(
        env: Env,
        owner: Address,
        loan_id: u64,
        amount: i128,
    ) -> Result<(), FirebreakError> {
        owner.require_auth();
        if amount <= 0 {
            return Err(FirebreakError::InvalidAmount);
        }
        let mut info = Self::load_position(&env, loan_id)?;
        if info.owner != owner {
            return Err(FirebreakError::Unauthorized);
        }

        let _ = Self::reconcile_inner(&env, &mut info);
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);

        if info.status != PodStatus::Active {
            return Err(match info.status {
                PodStatus::PendingApproval => FirebreakError::PodNotAuthorized,
                PodStatus::Quarantined => FirebreakError::PodQuarantined,
                PodStatus::Active => FirebreakError::PodNotAuthorized,
            });
        }

        let cfg = Self::load_asset(&env, &info.asset)?;
        let (price, decimals, _ts, _stale) = Self::resolve_price(&env, &cfg, true)?;
        let collateral_usd = Self::value_in_usd(info.recorded_collateral, price, decimals)?;
        let max_debt = collateral_usd
            .checked_mul(cfg.ltv_bps as i128)
            .ok_or(FirebreakError::ArithmeticOverflow)?
            / (MAX_BPS as i128);
        let new_debt = info
            .debt
            .checked_add(amount)
            .ok_or(FirebreakError::ArithmeticOverflow)?;
        if new_debt > max_debt {
            return Err(FirebreakError::InsufficientCollateral);
        }

        let cash_asset: Address = env
            .storage()
            .instance()
            .get(&DataKey::CashAsset)
            .ok_or(FirebreakError::NotInitialized)?;
        let pool_bal = token::Client::new(&env, &cash_asset).balance(&env.current_contract_address());
        if pool_bal < amount {
            return Err(FirebreakError::InsufficientLiquidity);
        }

        token::Client::new(&env, &cash_asset).transfer(
            &env.current_contract_address(),
            &owner,
            &amount,
        );
        info.debt = new_debt;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);
        Ok(())
    }

    /// Repay `tUSDC` debt into the shared Coordinator cash pool using a CAP-84 muxed `W...` address.
    /// Never calls the oracle so repayments stay live during price feed outages.
    /// Plain `C...` addresses (missing muxed id) or mismatched contracts are refused (`#10`).
    pub fn repay_via_muxed(
        env: Env,
        payer: Address,
        target: MuxedAddress,
        amount: i128,
    ) -> Result<u64, FirebreakError> {
        payer.require_auth();
        if amount <= 0 {
            return Err(FirebreakError::InvalidAmount);
        }
        if target.address() != env.current_contract_address() {
            return Err(FirebreakError::InvalidRepaymentAddress);
        }
        let loan_id = target.id().ok_or(FirebreakError::InvalidRepaymentAddress)?;

        let mut info = Self::load_position(&env, loan_id)?;
        let cash_asset: Address = env
            .storage()
            .instance()
            .get(&DataKey::CashAsset)
            .ok_or(FirebreakError::NotInitialized)?;

        let repay_amount = if amount > info.debt {
            info.debt
        } else {
            amount
        };
        if repay_amount <= 0 {
            return Err(FirebreakError::InvalidAmount);
        }

        token::Client::new(&env, &cash_asset).transfer(&payer, &target, &repay_amount);

        info.debt -= repay_amount;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);
        Ok(loan_id)
    }

    /// Permissionless compliance reconciliation checking both live authorization/freeze/KYC state
    /// and live pod balance. Never calls the oracle so compliance quarantines cannot be blocked.
    pub fn reconcile(env: Env, loan_id: u64) -> Result<(i128, PodStatus), FirebreakError> {
        let mut info = Self::load_position(&env, loan_id)?;
        let (delta, changed) = Self::reconcile_inner(&env, &mut info);
        if changed {
            env.storage()
                .persistent()
                .set(&DataKey::Position(loan_id), &info);
        }
        Ok((delta, info.status))
    }

    /// Release unencumbered collateral from a borrower's pod back to `owner`.
    /// Fails closed on stale or invalid SEP-40 prices when the position has active debt.
    pub fn withdraw(
        env: Env,
        owner: Address,
        loan_id: u64,
        amount: i128,
    ) -> Result<(), FirebreakError> {
        owner.require_auth();
        if amount <= 0 {
            return Err(FirebreakError::InvalidAmount);
        }
        let mut info = Self::load_position(&env, loan_id)?;
        if info.owner != owner {
            return Err(FirebreakError::Unauthorized);
        }

        let _ = Self::reconcile_inner(&env, &mut info);
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);

        if info.status != PodStatus::Active {
            return Err(match info.status {
                PodStatus::PendingApproval => FirebreakError::PodNotAuthorized,
                PodStatus::Quarantined => FirebreakError::PodQuarantined,
                PodStatus::Active => FirebreakError::PodNotAuthorized,
            });
        }
        if amount > info.recorded_collateral {
            return Err(FirebreakError::InsufficientCollateral);
        }

        let cfg = Self::load_asset(&env, &info.asset)?;
        let (price, decimals, _ts, _stale) = Self::resolve_price(&env, &cfg, true)?;
        let remaining = info.recorded_collateral - amount;
        let remaining_usd = Self::value_in_usd(remaining, price, decimals)?;
        let max_debt = remaining_usd
            .checked_mul(cfg.ltv_bps as i128)
            .ok_or(FirebreakError::ArithmeticOverflow)?
            / (MAX_BPS as i128);
        if info.debt > max_debt {
            return Err(FirebreakError::InsufficientCollateral);
        }

        info.recorded_collateral = remaining;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);

        env.invoke_contract::<()>(
            &info.pod,
            &Symbol::new(&env, "release"),
            (owner, amount).into_val(&env),
        );
        Ok(())
    }

    /// Authorized liquidator sweeps any remaining collateral from a compliance-quarantined pod
    /// and books unpaid debt into `FirstLossDeficit` in USD using SEP-40 price (falling back to
    /// cached last valid price or par if the oracle is offline).
    pub fn sweep_quarantined(
        env: Env,
        liquidator: Address,
        loan_id: u64,
    ) -> Result<i128, FirebreakError> {
        Self::require_liquidator(&env, &liquidator)?;

        let mut info = Self::load_position(&env, loan_id)?;
        let _ = Self::reconcile_inner(&env, &mut info);

        if info.status != PodStatus::Quarantined {
            return Err(FirebreakError::PodNotQuarantined);
        }

        let cfg = Self::load_asset(&env, &info.asset)?;
        let live_bal = token::Client::new(&env, &info.asset).balance(&info.pod);
        if live_bal > 0 {
            env.invoke_contract::<()>(
                &info.pod,
                &Symbol::new(&env, "release"),
                (liquidator.clone(), live_bal).into_val(&env),
            );
        }

        let seized_usd = match Self::resolve_price(&env, &cfg, false) {
            Ok((price, decimals, _ts, _stale)) => {
                Self::value_in_usd(live_bal, price, decimals).unwrap_or(live_bal)
            }
            Err(_) => live_bal,
        };
        let deficit = if info.debt > seized_usd {
            info.debt - seized_usd
        } else {
            0
        };
        Self::add_deficit(&env, deficit);

        PositionLiquidated {
            loan_id: info.loan_id,
            asset: info.asset.clone(),
            liquidator,
            seized: live_bal,
            deficit,
        }
        .publish(&env);

        info.recorded_collateral = 0;
        info.debt = 0;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);
        Ok(live_bal)
    }

    /// Liquidate an active pod that has breached its `liquidation_ltv_bps` due to a price drop.
    /// Keeps market price risk cleanly separated from compliance `Quarantined` status.
    pub fn liquidate_undercollateralized(
        env: Env,
        liquidator: Address,
        loan_id: u64,
    ) -> Result<i128, FirebreakError> {
        Self::require_liquidator(&env, &liquidator)?;

        let mut info = Self::load_position(&env, loan_id)?;
        let _ = Self::reconcile_inner(&env, &mut info);
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);

        if info.status != PodStatus::Active {
            return Err(match info.status {
                PodStatus::PendingApproval => FirebreakError::PodNotAuthorized,
                PodStatus::Quarantined => FirebreakError::PodQuarantined,
                PodStatus::Active => FirebreakError::PodNotAuthorized,
            });
        }

        let cfg = Self::load_asset(&env, &info.asset)?;
        let (price, decimals, _ts, _stale) = Self::resolve_price(&env, &cfg, true)?;
        let collateral_usd = Self::value_in_usd(info.recorded_collateral, price, decimals)?;
        let liq_threshold = collateral_usd
            .checked_mul(cfg.liquidation_ltv_bps as i128)
            .ok_or(FirebreakError::ArithmeticOverflow)?
            / (MAX_BPS as i128);
        if info.debt <= liq_threshold {
            return Err(FirebreakError::PositionHealthy);
        }

        let live_bal = token::Client::new(&env, &info.asset).balance(&info.pod);
        if live_bal > 0 {
            env.invoke_contract::<()>(
                &info.pod,
                &Symbol::new(&env, "release"),
                (liquidator.clone(), live_bal).into_val(&env),
            );
        }

        let seized_usd = Self::value_in_usd(live_bal, price, decimals)?;
        let deficit = if info.debt > seized_usd {
            info.debt - seized_usd
        } else {
            0
        };
        Self::add_deficit(&env, deficit);

        PositionLiquidated {
            loan_id: info.loan_id,
            asset: info.asset.clone(),
            liquidator,
            seized: live_bal,
            deficit,
        }
        .publish(&env);

        info.recorded_collateral = 0;
        info.debt = 0;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);
        Ok(live_bal)
    }

    /// Upgrade every non-pinned CAP-85 pod in the fleet atomically in 1 transaction.
    /// Requires both `admin` auth AND a valid Protocol 30 CAP-87 ML-DSA-44 co-signature
    /// over `(contract_id || new_wasm_hash || nonce_be)` with strictly monotonic `nonce`.
    pub fn upgrade_pod_fleet(
        env: Env,
        new_wasm_hash: BytesN<32>,
        nonce: u64,
        ml_dsa_sig: BytesN<2420>,
    ) -> Result<(), FirebreakError> {
        Self::require_admin(&env)?;

        let expected_nonce: u64 = env
            .storage()
            .instance()
            .get(&DataKey::UpgradeNonce)
            .unwrap_or(0)
            + 1;
        if nonce != expected_nonce {
            return Err(FirebreakError::InvalidNonce);
        }

        let pk: BytesN<1312> = env
            .storage()
            .instance()
            .get(&DataKey::MlDsaPubKey)
            .ok_or(FirebreakError::NotInitialized)?;

        let mut msg = Bytes::new(&env);
        msg.append(&env.current_contract_address().to_xdr(&env));
        msg.append(&new_wasm_hash.clone().into());
        msg.append(&Bytes::from_array(&env, &nonce.to_be_bytes()));

        let ctx = Bytes::from_slice(&env, ML_DSA_CONTEXT);
        env.crypto().ml_dsa_44_verify(&pk, &msg, &ml_dsa_sig, &ctx);

        let fleet_tag: String = env
            .storage()
            .instance()
            .get(&DataKey::FleetTag)
            .ok_or(FirebreakError::NotInitialized)?;
        env.executable_refs().set(&fleet_tag, &new_wasm_hash);
        env.storage()
            .instance()
            .set(&DataKey::UpgradeNonce, &nonce);
        Ok(())
    }

    // --- Read helpers ---

    pub fn position(env: Env, loan_id: u64) -> Result<PositionInfo, FirebreakError> {
        Self::load_position(&env, loan_id)
    }

    pub fn health(env: Env, loan_id: u64) -> Result<HealthInfo, FirebreakError> {
        let info = Self::load_position(&env, loan_id)?;
        let cfg = Self::load_asset(&env, &info.asset)?;
        let (price, decimals, timestamp, is_stale) = Self::resolve_price(&env, &cfg, false)?;
        let collateral_usd = Self::value_in_usd(info.recorded_collateral, price, decimals)?;
        let max_debt = collateral_usd
            .checked_mul(cfg.ltv_bps as i128)
            .ok_or(FirebreakError::ArithmeticOverflow)?
            / (MAX_BPS as i128);
        let liq_threshold = collateral_usd
            .checked_mul(cfg.liquidation_ltv_bps as i128)
            .ok_or(FirebreakError::ArithmeticOverflow)?
            / (MAX_BPS as i128);
        let healthy = info.status != PodStatus::Quarantined && !is_stale && info.debt <= liq_threshold;
        Ok(HealthInfo {
            collateral_usd,
            max_debt,
            debt: info.debt,
            oracle_price: price,
            oracle_decimals: decimals,
            oracle_timestamp: timestamp,
            is_stale,
            healthy,
        })
    }

    pub fn asset_config(env: Env, asset: Address) -> Result<AssetConfig, FirebreakError> {
        Self::load_asset(&env, &asset)
    }

    pub fn pool_cash_balance(env: Env) -> Result<i128, FirebreakError> {
        let cash_asset: Address = env
            .storage()
            .instance()
            .get(&DataKey::CashAsset)
            .ok_or(FirebreakError::NotInitialized)?;
        Ok(token::Client::new(&env, &cash_asset).balance(&env.current_contract_address()))
    }

    pub fn first_loss_deficit(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::FirstLossDeficit)
            .unwrap_or(0)
    }

    pub fn upgrade_nonce(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::UpgradeNonce)
            .unwrap_or(0)
    }

    pub fn fleet_wasm_hash(env: Env) -> Result<BytesN<32>, FirebreakError> {
        let fleet_tag: String = env
            .storage()
            .instance()
            .get(&DataKey::FleetTag)
            .ok_or(FirebreakError::NotInitialized)?;
        env.executable_refs()
            .get(&fleet_tag)
            .ok_or(FirebreakError::NotInitialized)
    }

    pub fn repayment_route(env: Env, loan_id: u64) -> Result<(Address, u64), FirebreakError> {
        let _ = Self::load_position(&env, loan_id)?;
        Ok((env.current_contract_address(), loan_id))
    }

    // --- Internal helpers ---

    /// Dual-rail compliance reconciliation (`AssetKind::Sac` and `AssetKind::OzRwa`).
    fn reconcile_inner(env: &Env, info: &mut PositionInfo) -> (i128, bool) {
        let mut changed = false;
        let mut delta: i128 = 0;

        let kind = env
            .storage()
            .persistent()
            .get::<_, AssetConfig>(&DataKey::Asset(info.asset.clone()))
            .map(|c| c.asset_kind)
            .unwrap_or(AssetKind::Sac);

        let is_compliant = match kind {
            AssetKind::Sac => token::StellarAssetClient::new(env, &info.asset).authorized(&info.pod),
            AssetKind::OzRwa => Self::check_oz_rwa_compliant(env, &info.asset, &info.pod),
        };

        if info.status == PodStatus::Active && !is_compliant {
            info.status = PodStatus::Quarantined;
            changed = true;
            PodFrozen {
                loan_id: info.loan_id,
                asset: info.asset.clone(),
                owner: info.owner.clone(),
                pod: info.pod.clone(),
            }
            .publish(env);
        } else if info.status == PodStatus::PendingApproval && is_compliant {
            info.status = PodStatus::Active;
            changed = true;
        }

        let live_bal = token::Client::new(env, &info.asset).balance(&info.pod);
        if live_bal < info.recorded_collateral {
            delta = info.recorded_collateral - live_bal;
            info.recorded_collateral = live_bal;
            info.clawed_back += delta;
            info.status = PodStatus::Quarantined;
            changed = true;
            ClawbackAttributed {
                loan_id: info.loan_id,
                asset: info.asset.clone(),
                owner: info.owner.clone(),
                pod: info.pod.clone(),
                shortfall: delta,
                total_clawed_back: info.clawed_back,
            }
            .publish(env);
        }

        (delta, changed)
    }

    fn check_oz_rwa_compliant(env: &Env, asset: &Address, pod: &Address) -> bool {
        let frozen: bool = env.invoke_contract(
            asset,
            &Symbol::new(env, "is_frozen"),
            (pod.clone(),).into_val(env),
        );
        if frozen {
            return false;
        }

        let frozen_tokens: i128 = env.invoke_contract(
            asset,
            &Symbol::new(env, "get_frozen_tokens"),
            (pod.clone(),).into_val(env),
        );
        if frozen_tokens > 0 {
            return false;
        }

        let verifier: Address = env.invoke_contract(
            asset,
            &Symbol::new(env, "identity_verifier"),
            ().into_val(env),
        );
        let verify_res = env.try_invoke_contract::<Val, soroban_sdk::Error>(
            &verifier,
            &Symbol::new(env, "verify_identity"),
            (pod.clone(),).into_val(env),
        );
        matches!(verify_res, Ok(Ok(_)))
    }

    fn resolve_price(
        env: &Env,
        cfg: &AssetConfig,
        require_fresh: bool,
    ) -> Result<(i128, u32, u64, bool), FirebreakError> {
        match &cfg.price_source {
            PriceSource::FixedPar => Ok((PAR_PRICE, PAR_DECIMALS, env.ledger().timestamp(), false)),
            PriceSource::Sep40(sc) => {
                let query = Sep40Asset::Other(sc.quote_symbol.clone());
                let raw_quote = env.try_invoke_contract::<Option<Sep40PriceData>, soroban_sdk::Error>(
                    &sc.oracle,
                    &Symbol::new(env, "lastprice"),
                    (query,).into_val(env),
                );
                let quote_opt = match raw_quote {
                    Ok(Ok(opt)) => opt,
                    _ => {
                        if require_fresh {
                            return Err(FirebreakError::InvalidOraclePrice);
                        }
                        return Ok(Self::fallback_price(env, &cfg.asset));
                    }
                };
                let quote = match quote_opt {
                    Some(q) if q.price > 0 => q,
                    _ => {
                        if require_fresh {
                            return Err(FirebreakError::InvalidOraclePrice);
                        }
                        return Ok(Self::fallback_price(env, &cfg.asset));
                    }
                };
                let decimals: u32 = match env.try_invoke_contract::<u32, soroban_sdk::Error>(
                    &sc.oracle,
                    &Symbol::new(env, "decimals"),
                    ().into_val(env),
                ) {
                    Ok(Ok(d)) => d,
                    _ => {
                        if require_fresh {
                            return Err(FirebreakError::InvalidOraclePrice);
                        }
                        return Ok(Self::fallback_price(env, &cfg.asset));
                    }
                };

                let now = env.ledger().timestamp();
                let is_stale = now.saturating_sub(quote.timestamp) > sc.max_age_secs;
                if is_stale && require_fresh {
                    return Err(FirebreakError::StaleOraclePrice);
                }

                if !is_stale {
                    env.storage().persistent().set(
                        &DataKey::LastPrice(cfg.asset.clone()),
                        &CachedPrice {
                            price: quote.price,
                            decimals,
                            timestamp: quote.timestamp,
                        },
                    );
                }
                Ok((quote.price, decimals, quote.timestamp, is_stale))
            }
        }
    }

    fn fallback_price(env: &Env, asset: &Address) -> (i128, u32, u64, bool) {
        if let Some(cached) = env
            .storage()
            .persistent()
            .get::<_, CachedPrice>(&DataKey::LastPrice(asset.clone()))
        {
            return (cached.price, cached.decimals, cached.timestamp, true);
        }
        (PAR_PRICE, PAR_DECIMALS, env.ledger().timestamp(), true)
    }

    fn value_in_usd(amount: i128, price: i128, decimals: u32) -> Result<i128, FirebreakError> {
        let denom = 10_i128
            .checked_pow(decimals)
            .ok_or(FirebreakError::ArithmeticOverflow)?;
        let num = amount
            .checked_mul(price)
            .ok_or(FirebreakError::ArithmeticOverflow)?;
        Ok(num / denom)
    }

    fn add_deficit(env: &Env, deficit: i128) {
        if deficit > 0 {
            let current_deficit: i128 = env
                .storage()
                .instance()
                .get(&DataKey::FirstLossDeficit)
                .unwrap_or(0);
            env.storage()
                .instance()
                .set(&DataKey::FirstLossDeficit, &(current_deficit + deficit));
        }
    }

    fn require_admin(env: &Env) -> Result<(), FirebreakError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(FirebreakError::NotInitialized)?;
        admin.require_auth();
        Ok(())
    }

    fn require_liquidator(env: &Env, liquidator: &Address) -> Result<(), FirebreakError> {
        liquidator.require_auth();
        let is_liq: bool = env
            .storage()
            .persistent()
            .get(&DataKey::Liquidator(liquidator.clone()))
            .unwrap_or(false);
        if !is_liq {
            return Err(FirebreakError::Unauthorized);
        }
        Ok(())
    }

    fn load_asset(env: &Env, asset: &Address) -> Result<AssetConfig, FirebreakError> {
        env.storage()
            .persistent()
            .get(&DataKey::Asset(asset.clone()))
            .ok_or(FirebreakError::AssetNotRegistered)
    }

    fn load_position(env: &Env, loan_id: u64) -> Result<PositionInfo, FirebreakError> {
        env.storage()
            .persistent()
            .get(&DataKey::Position(loan_id))
            .ok_or(FirebreakError::PodNotFound)
    }
}

#[cfg(test)]
mod test;
