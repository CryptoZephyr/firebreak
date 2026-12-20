#![no_std]

use firebreak_sdk::{AssetConfig, FirebreakError, PodStatus, PositionInfo};
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address, Bytes,
    BytesN, ContractExecutable, ContractExecutableRef, Env, IntoVal, MuxedAddress, String, Symbol,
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

        // Set the CAP-85 ExternalRef entry pointing all non-pinned pods to v1 Wasm.
        env.executable_refs().set(&fleet_tag, &pod_wasm_v1);

        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::CashAsset, &cash_asset);
        env.storage().instance().set(&DataKey::FleetTag, &fleet_tag);
        env.storage().instance().set(&DataKey::MlDsaPubKey, &ml_dsa_pk);
        env.storage().instance().set(&DataKey::UpgradeNonce, &0_u64);
        env.storage().instance().set(&DataKey::NextLoanId, &1_u64);
        env.storage().instance().set(&DataKey::FirstLossDeficit, &0_i128);
        Ok(())
    }

    /// Register a regulated collateral SAC (e.g. `tTBILL`, `tEUR`, or a custom regulated SAC).
    pub fn register_asset(
        env: Env,
        asset: Address,
        symbol: Symbol,
        ltv_bps: u32,
    ) -> Result<(), FirebreakError> {
        Self::require_admin(&env)?;
        if ltv_bps == 0 || ltv_bps > MAX_BPS {
            return Err(FirebreakError::InvalidLtv);
        }
        let cfg = AssetConfig {
            asset: asset.clone(),
            symbol,
            ltv_bps,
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
    /// Starts in `PodStatus::PendingApproval` until the issuer authorizes the pod
    /// (or admin calls `authorize_pod`).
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

    /// Deposit regulated SAC collateral into the borrower's dedicated pod.
    /// Runs `reconcile_inner` first so freezes or clawbacks are detected immediately.
    /// Explicitly rejects `PendingApproval` (`#5`) and `Quarantined` (`#4`).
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

    /// Borrow unrestricted cash (`tUSDC`) from the single shared Coordinator pool
    /// against collateral isolated in `loan_id`'s segregated pod.
    /// Runs `reconcile_inner` first to block borrowing against frozen or clawed-back pods.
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

        let cfg: AssetConfig = env
            .storage()
            .persistent()
            .get(&DataKey::Asset(info.asset.clone()))
            .ok_or(FirebreakError::AssetNotRegistered)?;

        let new_debt = info.debt + amount;
        let max_debt = info.recorded_collateral * (cfg.ltv_bps as i128) / (MAX_BPS as i128);
        if new_debt > max_debt {
            return Err(FirebreakError::InsufficientCollateral);
        }

        let cash_asset: Address = env
            .storage()
            .instance()
            .get(&DataKey::CashAsset)
            .ok_or(FirebreakError::NotInitialized)?;
        let cash_client = token::Client::new(&env, &cash_asset);
        let pool_bal = cash_client.balance(&env.current_contract_address());
        if pool_bal < amount {
            return Err(FirebreakError::InsufficientLiquidity);
        }

        info.debt = new_debt;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);

        cash_client.transfer(&env.current_contract_address(), &owner, &amount);
        Ok(())
    }

    /// Repay unrestricted cash (`tUSDC`) into the shared Coordinator pool using a
    /// CAP-84 muxed contract address (`W...`) whose id identifies the `loan_id`.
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

        // Send directly to the CAP-84 W... address so the SAC transfer event carries `to_muxed_id`.
        token::Client::new(&env, &cash_asset).transfer(&payer, &target, &repay_amount);

        info.debt -= repay_amount;
        env.storage()
            .persistent()
            .set(&DataKey::Position(loan_id), &info);
        Ok(loan_id)
    }

    /// Permissionless reconciliation checking both live SAC authorization and live pod balance.
    /// Any freeze or clawback shortfall quarantines ONLY this pod, leaving all other borrowers intact.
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
    /// Runs `reconcile_inner` first so frozen or clawed-back pods quarantine immediately.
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

        let cfg: AssetConfig = env
            .storage()
            .persistent()
            .get(&DataKey::Asset(info.asset.clone()))
            .ok_or(FirebreakError::AssetNotRegistered)?;

        let remaining = info.recorded_collateral - amount;
        let max_debt = remaining * (cfg.ltv_bps as i128) / (MAX_BPS as i128);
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

    /// Authorized liquidator sweeps any remaining collateral from a quarantined pod
    /// and books unpaid debt into `FirstLossDeficit` so healthy borrowers bear zero contagion.
    pub fn sweep_quarantined(
        env: Env,
        liquidator: Address,
        loan_id: u64,
    ) -> Result<i128, FirebreakError> {
        liquidator.require_auth();
        let is_liq: bool = env
            .storage()
            .persistent()
            .get(&DataKey::Liquidator(liquidator.clone()))
            .unwrap_or(false);
        if !is_liq {
            return Err(FirebreakError::Unauthorized);
        }

        let mut info = Self::load_position(&env, loan_id)?;
        let _ = Self::reconcile_inner(&env, &mut info);

        if info.status != PodStatus::Quarantined {
            return Err(FirebreakError::PodNotQuarantined);
        }

        let live_bal = token::Client::new(&env, &info.asset).balance(&info.pod);
        if live_bal > 0 {
            env.invoke_contract::<()>(
                &info.pod,
                &Symbol::new(&env, "release"),
                (liquidator.clone(), live_bal).into_val(&env),
            );
        }

        // Book any uncovered debt against the protocol's first-loss deficit buffer.
        let deficit = if info.debt > live_bal {
            info.debt - live_bal
        } else {
            0
        };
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
        // Panics with Error(Crypto, InvalidInput) on any invalid or replayed signature.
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

    pub fn asset_config(env: Env, asset: Address) -> Result<AssetConfig, FirebreakError> {
        env.storage()
            .persistent()
            .get(&DataKey::Asset(asset))
            .ok_or(FirebreakError::AssetNotRegistered)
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

    /// Return `(coordinator_address, loan_id)` so clients can derive the CAP-84 `W...` address
    /// deterministically via `StrKey.encodeMuxedContract` / `deriveRepaymentAddress`.
    pub fn repayment_route(env: Env, loan_id: u64) -> Result<(Address, u64), FirebreakError> {
        let _ = Self::load_position(&env, loan_id)?;
        Ok((env.current_contract_address(), loan_id))
    }

    // --- Internal helpers ---

    /// Inspects both live SAC authorization and live pod balance.
    /// - `PendingApproval`: stays `PendingApproval` when unauthorized (so early deposits return `#5`),
    ///   upgrades to `Active` once issuer authorizes the pod.
    /// - `Active`: flips to sticky `Quarantined` and emits `PodFrozen` if issuer freezes the pod.
    /// - Any state: if `live_bal < recorded_collateral`, attributes 100% of shortfall to this loan,
    ///   flips to sticky `Quarantined`, and emits `ClawbackAttributed`.
    fn reconcile_inner(env: &Env, info: &mut PositionInfo) -> (i128, bool) {
        let mut changed = false;
        let mut delta: i128 = 0;

        let is_auth = token::StellarAssetClient::new(env, &info.asset).authorized(&info.pod);
        if info.status == PodStatus::Active && !is_auth {
            info.status = PodStatus::Quarantined;
            changed = true;
            PodFrozen {
                loan_id: info.loan_id,
                asset: info.asset.clone(),
                owner: info.owner.clone(),
                pod: info.pod.clone(),
            }
            .publish(env);
        } else if info.status == PodStatus::PendingApproval && is_auth {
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

    fn require_admin(env: &Env) -> Result<(), FirebreakError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(FirebreakError::NotInitialized)?;
        admin.require_auth();
        Ok(())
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
