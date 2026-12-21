#![cfg(test)]

use super::*;
use firebreak_sdk::{
    AssetKind, FirebreakClient, FirebreakError, PodStatus, PriceSource, Sep40Asset, Sep40Config,
    Sep40PriceData,
};
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger, MuxedAddress as _},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, MuxedAddress, String, Symbol,
};

// --- Mock SEP-40 Oracle (Reflector / RedStone ABI) ---

#[contracttype]
#[derive(Clone)]
enum MockOracleKey {
    Price(Symbol),
    Timestamp(Symbol),
    Decimals,
    ReturnNone(Symbol),
}

#[contract]
pub struct MockSep40Oracle;

#[contractimpl]
impl MockSep40Oracle {
    pub fn set_decimals(e: Env, dec: u32) {
        e.storage().instance().set(&MockOracleKey::Decimals, &dec);
    }

    pub fn set_price(e: Env, sym: Symbol, price: i128, timestamp: u64) {
        e.storage()
            .instance()
            .set(&MockOracleKey::ReturnNone(sym.clone()), &false);
        e.storage()
            .instance()
            .set(&MockOracleKey::Price(sym.clone()), &price);
        e.storage()
            .instance()
            .set(&MockOracleKey::Timestamp(sym), &timestamp);
    }

    pub fn set_missing(e: Env, sym: Symbol) {
        e.storage()
            .instance()
            .set(&MockOracleKey::ReturnNone(sym), &true);
    }

    pub fn decimals(e: Env) -> u32 {
        e.storage()
            .instance()
            .get(&MockOracleKey::Decimals)
            .unwrap_or(14)
    }

    pub fn lastprice(e: Env, asset: Sep40Asset) -> Option<Sep40PriceData> {
        let sym = match asset {
            Sep40Asset::Other(s) => s,
            Sep40Asset::Stellar(_) => return None,
        };
        let none: bool = e
            .storage()
            .instance()
            .get(&MockOracleKey::ReturnNone(sym.clone()))
            .unwrap_or(false);
        if none {
            return None;
        }
        let price: i128 = e.storage().instance().get(&MockOracleKey::Price(sym.clone()))?;
        let timestamp: u64 = e
            .storage()
            .instance()
            .get(&MockOracleKey::Timestamp(sym))
            .unwrap_or(0);
        Some(Sep40PriceData { price, timestamp })
    }
}

// --- Mock OpenZeppelin ERC-3643 IdentityVerifier + RWAToken ---

#[contracttype]
#[derive(Clone)]
enum MockIdKey {
    Verified(Address),
}

#[contract]
pub struct MockIdentityVerifier;

#[contractimpl]
impl MockIdentityVerifier {
    pub fn set_verified(e: Env, account: Address, ok: bool) {
        e.storage()
            .persistent()
            .set(&MockIdKey::Verified(account), &ok);
    }

    pub fn verify_identity(e: Env, account: Address) {
        let ok: bool = e
            .storage()
            .persistent()
            .get(&MockIdKey::Verified(account))
            .unwrap_or(false);
        assert!(ok, "identity verification failed");
    }
}

#[contracttype]
#[derive(Clone)]
enum MockRwaKey {
    Verifier,
    Bal(Address),
    Frozen(Address),
    FrozenTokens(Address),
}

#[contract]
pub struct MockOzRwaToken;

#[contractimpl]
impl MockOzRwaToken {
    pub fn init(e: Env, verifier: Address) {
        e.storage().instance().set(&MockRwaKey::Verifier, &verifier);
    }

    pub fn identity_verifier(e: Env) -> Address {
        e.storage().instance().get(&MockRwaKey::Verifier).unwrap()
    }

    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage()
            .persistent()
            .get(&MockRwaKey::Bal(id))
            .unwrap_or(0)
    }

    pub fn mint(e: Env, to: Address, amount: i128) {
        let b = Self::balance(e.clone(), to.clone()) + amount;
        e.storage().persistent().set(&MockRwaKey::Bal(to), &b);
    }

    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        assert!(!Self::is_frozen(e.clone(), from.clone()), "from frozen");
        let fb = Self::balance(e.clone(), from.clone());
        let frz = Self::get_frozen_tokens(e.clone(), from.clone());
        assert!(fb - frz >= amount, "insufficient free tokens");
        e.storage()
            .persistent()
            .set(&MockRwaKey::Bal(from), &(fb - amount));
        let tb = Self::balance(e.clone(), to.clone());
        e.storage()
            .persistent()
            .set(&MockRwaKey::Bal(to), &(tb + amount));
    }

    pub fn is_frozen(e: Env, user: Address) -> bool {
        e.storage()
            .persistent()
            .get(&MockRwaKey::Frozen(user))
            .unwrap_or(false)
    }

    pub fn get_frozen_tokens(e: Env, user: Address) -> i128 {
        e.storage()
            .persistent()
            .get(&MockRwaKey::FrozenTokens(user))
            .unwrap_or(0)
    }

    pub fn set_address_frozen(e: Env, user: Address, freeze: bool) {
        e.storage()
            .persistent()
            .set(&MockRwaKey::Frozen(user), &freeze);
    }

    pub fn freeze_partial_tokens(e: Env, user: Address, amount: i128) {
        e.storage()
            .persistent()
            .set(&MockRwaKey::FrozenTokens(user), &amount);
    }

    pub fn forced_transfer(e: Env, from: Address, to: Address, amount: i128) {
        let fb = Self::balance(e.clone(), from.clone());
        assert!(fb >= amount, "insufficient balance");
        e.storage()
            .persistent()
            .set(&MockRwaKey::Bal(from), &(fb - amount));
        let tb = Self::balance(e.clone(), to.clone());
        e.storage()
            .persistent()
            .set(&MockRwaKey::Bal(to), &(tb + amount));
    }
}

fn setup_env() -> (
    Env,
    Address,
    Address,
    Address,
    Address,
    Address,
    Address,
    Address,
    FirebreakCoordinatorClient<'static>,
) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(10_000);

    let admin = Address::generate(&env);
    let issuer = Address::generate(&env);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    let liquidator = Address::generate(&env);

    let ttbill_sac = env.register_stellar_asset_contract_v2(issuer.clone());
    ttbill_sac
        .issuer()
        .set_flag(soroban_sdk::testutils::IssuerFlags::RequiredFlag);
    ttbill_sac
        .issuer()
        .set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    ttbill_sac
        .issuer()
        .set_flag(soroban_sdk::testutils::IssuerFlags::ClawbackEnabledFlag);
    let ttbill_id = ttbill_sac.address();

    let teur_sac = env.register_stellar_asset_contract_v2(issuer.clone());
    teur_sac
        .issuer()
        .set_flag(soroban_sdk::testutils::IssuerFlags::RequiredFlag);
    teur_sac
        .issuer()
        .set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    teur_sac
        .issuer()
        .set_flag(soroban_sdk::testutils::IssuerFlags::ClawbackEnabledFlag);
    let teur_id = teur_sac.address();

    let tusdc_id = env
        .register_stellar_asset_contract_v2(issuer.clone())
        .address();

    let ttbill_admin = StellarAssetClient::new(&env, &ttbill_id);
    let teur_admin = StellarAssetClient::new(&env, &teur_id);
    let tusdc_admin = StellarAssetClient::new(&env, &tusdc_id);

    ttbill_admin.set_authorized(&alice, &true);
    ttbill_admin.set_authorized(&bob, &true);
    ttbill_admin.set_authorized(&liquidator, &true);
    teur_admin.set_authorized(&alice, &true);

    ttbill_admin.mint(&alice, &1_000);
    ttbill_admin.mint(&bob, &1_000);
    teur_admin.mint(&alice, &1_000);

    let coord_id = env.register(FirebreakCoordinator, ());
    let coord = FirebreakCoordinatorClient::new(&env, &coord_id);

    let pod_wasm = include_bytes!("../../../target/wasm32v1-none/v1/firebreak_pod.wasm");
    let wasm_hash: BytesN<32> = env.deployer().upload_contract_wasm(pod_wasm.as_slice());

    let ml_dsa_pk = BytesN::from_array(&env, &[7u8; 1312]);
    coord.initialize(
        &admin,
        &tusdc_id,
        &wasm_hash,
        &String::from_str(&env, "FIREBREAK_POD"),
        &ml_dsa_pk,
    );

    tusdc_admin.mint(&coord_id, &50_000);

    coord.register_asset(
        &ttbill_id,
        &Symbol::new(&env, "tTBILL"),
        &5_000,
        &7_500,
        &AssetKind::Sac,
        &PriceSource::FixedPar,
    );
    coord.register_asset(
        &teur_id,
        &Symbol::new(&env, "tEUR"),
        &5_000,
        &7_500,
        &AssetKind::Sac,
        &PriceSource::FixedPar,
    );
    coord.register_liquidator(&liquidator);

    let static_coord: FirebreakCoordinatorClient<'static> = unsafe { core::mem::transmute(coord) };

    (
        env,
        alice,
        bob,
        liquidator,
        ttbill_id,
        teur_id,
        tusdc_id,
        coord_id,
        static_coord,
    )
}

#[test]
fn isolates_clawback_across_borrowers_and_supports_muxed_repay() {
    let (env, alice, bob, liquidator, ttbill_id, teur_id, tusdc_id, coord_id, coord) =
        setup_env();
    let ttbill_admin = StellarAssetClient::new(&env, &ttbill_id);
    let ttbill = TokenClient::new(&env, &ttbill_id);
    let teur = TokenClient::new(&env, &teur_id);
    let tusdc = TokenClient::new(&env, &tusdc_id);

    let sdk = FirebreakClient::new(&env, coord_id.clone());
    let (alice_loan, alice_pod) = sdk.ensure_pod(&alice, &ttbill_id);
    let (bob_loan, bob_pod) = coord.create_pod(&bob, &ttbill_id);
    let (alice_eur_loan, alice_eur_pod) = coord.create_pod(&alice, &teur_id);
    let teur_admin = StellarAssetClient::new(&env, &teur_id);

    assert_eq!(
        coord.try_deposit(&alice, &alice_loan, &500),
        Err(Ok(FirebreakError::PodNotAuthorized))
    );
    assert_eq!(coord.position(&alice_loan).status, PodStatus::PendingApproval);

    ttbill_admin.set_authorized(&alice_pod, &true);
    ttbill_admin.set_authorized(&bob_pod, &true);
    teur_admin.set_authorized(&alice_eur_pod, &true);

    sdk.deposit_to_pod(&alice, alice_loan, 500);
    coord.deposit(&bob, &bob_loan, &500);
    coord.deposit(&alice, &alice_eur_loan, &400);
    assert_eq!(teur.balance(&alice), 600);

    assert_eq!(
        coord.try_borrow(&bob, &bob_loan, &251),
        Err(Ok(FirebreakError::InsufficientCollateral))
    );

    coord.borrow(&alice, &alice_loan, &200);
    coord.borrow(&bob, &bob_loan, &250);
    assert_eq!(tusdc.balance(&alice), 200);
    assert_eq!(tusdc.balance(&bob), 250);

    let plain_target = MuxedAddress::from(&coord_id);
    assert_eq!(
        coord.try_repay_via_muxed(&alice, &plain_target, &200),
        Err(Ok(FirebreakError::InvalidRepaymentAddress))
    );

    let w_alice = MuxedAddress::new(coord_id.clone(), alice_loan);
    let paid_loan = coord.repay_via_muxed(&alice, &w_alice, &200);
    assert_eq!(paid_loan, alice_loan);
    assert_eq!(coord.position(&alice_loan).debt, 0);
    assert_eq!(coord.pool_cash_balance(), 49_750);

    ttbill_admin.set_authorized(&bob_pod, &false);
    let (freeze_delta, freeze_status) = sdk.reconcile(bob_loan);
    assert_eq!(freeze_delta, 0);
    assert_eq!(freeze_status, PodStatus::Quarantined);
    assert!(sdk.is_quarantined(bob_loan));
    assert!(!sdk.is_quarantined(alice_loan));

    ttbill_admin.clawback(&bob_pod, &400);
    let (delta, status) = sdk.reconcile(bob_loan);
    assert_eq!(delta, 400);
    assert_eq!(status, PodStatus::Quarantined);

    ttbill_admin.set_authorized(&bob_pod, &true);
    assert_eq!(
        coord.try_deposit(&bob, &bob_loan, &100),
        Err(Ok(FirebreakError::PodQuarantined))
    );

    sdk.release_from_pod(&alice, alice_loan, 500);
    assert_eq!(ttbill.balance(&alice), 1_000);
    assert_eq!(ttbill.balance(&alice_pod), 0);

    let swept = coord.sweep_quarantined(&liquidator, &bob_loan);
    assert_eq!(swept, 100);
    assert_eq!(ttbill.balance(&liquidator), 100);
    assert_eq!(coord.first_loss_deficit(), 150);
}

#[test]
fn upgrade_pod_fleet_rejects_bad_nonce() {
    let (env, _alice, _bob, _liq, _ttbill, _teur, _tusdc, _coord_id, coord) = setup_env();
    let new_hash = BytesN::from_array(&env, &[9u8; 32]);
    let fake_sig = BytesN::from_array(&env, &[0u8; 2420]);

    assert_eq!(
        coord.try_upgrade_pod_fleet(&new_hash, &2, &fake_sig),
        Err(Ok(FirebreakError::InvalidNonce))
    );
    assert_eq!(
        coord.try_upgrade_pod_fleet(&new_hash, &0, &fake_sig),
        Err(Ok(FirebreakError::InvalidNonce))
    );
}

#[test]
fn oz_rwa_isolates_full_partial_freeze_kyc_revocation_and_forced_transfer() {
    let (env, alice, bob, liquidator, _ttbill, _teur, _tusdc, coord_id, coord) = setup_env();

    let verifier_id = env.register(MockIdentityVerifier, ());
    let verifier = MockIdentityVerifierClient::new(&env, &verifier_id);
    let rwa_id = env.register(MockOzRwaToken, ());
    let rwa = MockOzRwaTokenClient::new(&env, &rwa_id);
    rwa.init(&verifier_id);

    rwa.mint(&alice, &1_000);
    rwa.mint(&bob, &1_000);

    coord.register_asset(
        &rwa_id,
        &Symbol::new(&env, "rwaXAU"),
        &5_000,
        &7_500,
        &AssetKind::OzRwa,
        &PriceSource::FixedPar,
    );

    let sdk = FirebreakClient::new(&env, coord_id);
    let (loan1, pod1) = sdk.ensure_pod(&alice, &rwa_id);
    let (loan2, pod2) = coord.create_pod(&bob, &rwa_id);
    let (loan3, pod3) = coord.create_pod(&bob, &rwa_id);

    // Pre-KYC deposit MUST fail with PodNotAuthorized (#5).
    assert_eq!(
        coord.try_deposit(&alice, &loan1, &100),
        Err(Ok(FirebreakError::PodNotAuthorized))
    );

    // Approve KYC for all three pods.
    verifier.set_verified(&pod1, &true);
    verifier.set_verified(&pod2, &true);
    verifier.set_verified(&pod3, &true);

    sdk.deposit_to_pod(&alice, loan1, 500);
    coord.deposit(&bob, &loan2, &500);
    coord.deposit(&bob, &loan3, &500);

    // 1. Partial token freeze on Pod #2 quarantines ONLY Pod #2.
    rwa.freeze_partial_tokens(&pod2, &1);
    let (_d, st2) = sdk.reconcile(loan2);
    assert_eq!(st2, PodStatus::Quarantined);
    assert!(!sdk.is_quarantined(loan1));

    // 2. Forced transfer seizure on Pod #2 attributes shortfall to clawback counter.
    rwa.forced_transfer(&pod2, &liquidator, &300);
    let (delta2, _) = sdk.reconcile(loan2);
    assert_eq!(delta2, 300);
    assert_eq!(coord.position(&loan2).clawed_back, 300);

    // 3. KYC revocation on Pod #3 quarantines ONLY Pod #3.
    verifier.set_verified(&pod3, &false);
    let (_d3, st3) = sdk.reconcile(loan3);
    assert_eq!(st3, PodStatus::Quarantined);
    assert!(!sdk.is_quarantined(loan1));

    // Pod #1 withdraws full 500 intact.
    sdk.release_from_pod(&alice, loan1, 500);
    assert_eq!(rwa.balance(&alice), 1_000);
}

#[test]
fn sep40_oracle_dynamic_ltv_staleness_and_price_liquidation() {
    let (env, alice, _bob, liquidator, _ttbill, teur_id, _tusdc, coord_id, coord) = setup_env();
    let teur_admin = StellarAssetClient::new(&env, &teur_id);
    let teur = TokenClient::new(&env, &teur_id);

    let oracle_id = env.register(MockSep40Oracle, ());
    let oracle = MockSep40OracleClient::new(&env, &oracle_id);
    let sym = Symbol::new(&env, "EUR");
    oracle.set_decimals(&14);
    oracle.set_price(&sym, &100_000_000_000_000, &10_000); // $1.00

    let oracle_asset_id = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let oa_admin = StellarAssetClient::new(&env, &oracle_asset_id);
    oa_admin.mint(&alice, &1_000);

    coord.register_asset(
        &oracle_asset_id,
        &sym,
        &5_000, // 50% borrow LTV
        &7_500, // 75% liquidation LTV
        &AssetKind::Sac,
        &PriceSource::Sep40(Sep40Config {
            oracle: oracle_id.clone(),
            quote_symbol: sym.clone(),
            max_age_secs: 3_600,
        }),
    );

    let (loan_id, pod_id) = coord.create_pod(&alice, &oracle_asset_id);
    oa_admin.set_authorized(&pod_id, &true);
    coord.deposit(&alice, &loan_id, &1_000);

    // At $1.00, max borrow is 500.
    coord.borrow(&alice, &loan_id, &500);
    assert_eq!(
        coord.try_borrow(&alice, &loan_id, &1),
        Err(Ok(FirebreakError::InsufficientCollateral))
    );

    // Rising price ($2.00) expands borrow capacity to 1,000.
    oracle.set_price(&sym, &200_000_000_000_000, &10_000);
    let h_up = coord.health(&loan_id);
    assert_eq!(h_up.collateral_usd, 2_000);
    assert_eq!(h_up.max_debt, 1_000);
    assert!(h_up.healthy);
    coord.borrow(&alice, &loan_id, &250); // total debt = 750

    // Stale quote fails closed (#15) on borrow and withdraw, while repay + reconcile stay live!
    env.ledger().set_timestamp(20_000);
    assert_eq!(
        coord.try_borrow(&alice, &loan_id, &10),
        Err(Ok(FirebreakError::StaleOraclePrice))
    );
    assert_eq!(
        coord.try_withdraw(&alice, &loan_id, &10),
        Err(Ok(FirebreakError::StaleOraclePrice))
    );
    let h_stale = coord.health(&loan_id);
    assert!(h_stale.is_stale);
    assert!(!h_stale.healthy);

    let (_d, st) = coord.reconcile(&loan_id);
    assert_eq!(st, PodStatus::Active);
    let w_alice = MuxedAddress::new(coord_id.clone(), loan_id);
    coord.repay_via_muxed(&alice, &w_alice, &50); // debt = 700

    // Falling price ($0.80 -> collateral $800, 75% liq threshold = $600 < $700 debt) triggers liquidation.
    oracle.set_price(&sym, &80_000_000_000_000, &20_000);
    let h_down = coord.health(&loan_id);
    assert!(!h_down.healthy);

    let seized = coord.liquidate_undercollateralized(&liquidator, &loan_id);
    assert_eq!(seized, 1_000);
    assert_eq!(teur.balance(&liquidator), 0); // separate asset from tEUR

    // Missing/zero price fails closed (#16).
    oracle.set_missing(&sym);
    assert_eq!(
        coord.try_borrow(&alice, &loan_id, &1),
        Err(Ok(FirebreakError::InvalidOraclePrice))
    );
    let _ = teur_admin;
}

#[test]
fn deterministic_64_scenario_isolation_invariants() {
    for rail in [0u32, 1u32] {
        for fault in 0u32..4 {
            for amount_idx in 0u32..8 {
                let (env, alice, bob, liquidator, ttbill_id, _teur, _tusdc, coord_id, coord) =
                    setup_env();
                let dep = 200_i128 + (amount_idx as i128) * 100;

                if rail == 0 {
                    // Classic SAC rail
                    let admin = StellarAssetClient::new(&env, &ttbill_id);
                    let token = TokenClient::new(&env, &ttbill_id);
                    let sdk = FirebreakClient::new(&env, coord_id);
                    let (l1, p1) = sdk.ensure_pod(&alice, &ttbill_id);
                    let (l2, p2) = coord.create_pod(&bob, &ttbill_id);
                    admin.set_authorized(&p1, &true);
                    admin.set_authorized(&p2, &true);
                    sdk.deposit_to_pod(&alice, l1, dep);
                    coord.deposit(&bob, &l2, &dep);

                    match fault {
                        0 => admin.set_authorized(&p2, &false),
                        1 => {
                            admin.set_authorized(&p2, &false);
                            admin.clawback(&p2, &(dep / 2));
                        }
                        2 => admin.clawback(&p2, &dep),
                        _ => {}
                    }
                    let _ = sdk.reconcile(l2);
                    assert!(!sdk.is_quarantined(l1));
                    sdk.release_from_pod(&alice, l1, dep);
                    assert_eq!(token.balance(&p1), 0);
                    let _ = liquidator;
                } else {
                    // OpenZeppelin ERC-3643 rail
                    let verifier_id = env.register(MockIdentityVerifier, ());
                    let verifier = MockIdentityVerifierClient::new(&env, &verifier_id);
                    let rwa_id = env.register(MockOzRwaToken, ());
                    let rwa = MockOzRwaTokenClient::new(&env, &rwa_id);
                    rwa.init(&verifier_id);
                    rwa.mint(&alice, &dep);
                    rwa.mint(&bob, &dep);
                    coord.register_asset(
                        &rwa_id,
                        &Symbol::new(&env, "rwaXAU"),
                        &5_000,
                        &7_500,
                        &AssetKind::OzRwa,
                        &PriceSource::FixedPar,
                    );

                    let sdk = FirebreakClient::new(&env, coord_id);
                    let (l1, p1) = sdk.ensure_pod(&alice, &rwa_id);
                    let (l2, p2) = coord.create_pod(&bob, &rwa_id);
                    verifier.set_verified(&p1, &true);
                    verifier.set_verified(&p2, &true);
                    sdk.deposit_to_pod(&alice, l1, dep);
                    coord.deposit(&bob, &l2, &dep);

                    match fault {
                        0 => rwa.set_address_frozen(&p2, &true),
                        1 => rwa.freeze_partial_tokens(&p2, &1),
                        2 => verifier.set_verified(&p2, &false),
                        _ => rwa.forced_transfer(&p2, &liquidator, &(dep / 2)),
                    }
                    let _ = sdk.reconcile(l2);
                    assert!(sdk.is_quarantined(l2));
                    assert!(!sdk.is_quarantined(l1));
                    sdk.release_from_pod(&alice, l1, dep);
                    assert_eq!(rwa.balance(&alice), dep);
                }
            }
        }
    }
}

#[test]
fn direct_pod_release_bypass_is_rejected_without_coordinator_auth() {
    let (env, _alice, bob, _liq, ttbill_id, _teur_id, _tusdc_id, _coord_id, coord) = setup_env();
    let ttbill_admin = StellarAssetClient::new(&env, &ttbill_id);

    let (bob_loan, bob_pod) = coord.create_pod(&bob, &ttbill_id);
    ttbill_admin.set_authorized(&bob_pod, &true);
    coord.deposit(&bob, &bob_loan, &500);

    // Disable mock_all_auths so coordinator.require_auth() is enforced strictly.
    env.set_auths(&[]);
    let pod_client = firebreak_pod::FirebreakPodClient::new(&env, &bob_pod);
    assert!(pod_client.try_release(&bob, &100).is_err());
}

#[test]
fn cross_owner_pin_to_wasm_is_rejected() {
    let (env, _alice, bob, _liq, ttbill_id, _teur_id, _tusdc_id, _coord_id, coord) = setup_env();
    let (_bob_loan, bob_pod) = coord.create_pod(&bob, &ttbill_id);
    let dummy_hash = BytesN::from_array(&env, &[5u8; 32]);

    // Without Bob's owner authorization, pin_to_wasm must fail.
    env.set_auths(&[]);
    let pod_client = firebreak_pod::FirebreakPodClient::new(&env, &bob_pod);
    assert!(pod_client.try_pin_to_wasm(&dummy_hash).is_err());
}

#[test]
fn adversarial_access_and_state_refusals() {
    let (env, alice, bob, _liq, ttbill_id, _teur_id, _tusdc_id, _coord_id, coord) = setup_env();
    let ttbill_admin = StellarAssetClient::new(&env, &ttbill_id);

    // Unregistered SAC fails with AssetNotRegistered (#3), then succeeds after registration.
    let custom_issuer = Address::generate(&env);
    let custom_sac = env.register_stellar_asset_contract_v2(custom_issuer).address();
    assert_eq!(
        coord.try_create_pod(&alice, &custom_sac),
        Err(Ok(FirebreakError::AssetNotRegistered))
    );
    coord.register_asset(
        &custom_sac,
        &Symbol::new(&env, "tCUST"),
        &5_000,
        &7_500,
        &AssetKind::Sac,
        &PriceSource::FixedPar,
    );
    let (_custom_loan, _custom_pod) = coord.create_pod(&alice, &custom_sac);

    // Brand-new PendingApproval pod rejects deposit, borrow, and withdraw with #5.
    let (alice_loan, alice_pod) = coord.create_pod(&alice, &ttbill_id);
    let (bob_loan, bob_pod) = coord.create_pod(&bob, &ttbill_id);
    assert_eq!(
        coord.try_deposit(&alice, &alice_loan, &100),
        Err(Ok(FirebreakError::PodNotAuthorized))
    );
    assert_eq!(
        coord.try_borrow(&alice, &alice_loan, &50),
        Err(Ok(FirebreakError::PodNotAuthorized))
    );
    assert_eq!(
        coord.try_withdraw(&alice, &alice_loan, &50),
        Err(Ok(FirebreakError::PodNotAuthorized))
    );
    assert_eq!(coord.position(&alice_loan).status, PodStatus::PendingApproval);

    // Authorize pods and deposit collateral.
    ttbill_admin.set_authorized(&alice_pod, &true);
    ttbill_admin.set_authorized(&bob_pod, &true);
    coord.deposit(&alice, &alice_loan, &500);
    coord.deposit(&bob, &bob_loan, &500);

    // Cross-owner deposit, borrow, and withdraw fail with Unauthorized (#11).
    assert_eq!(
        coord.try_deposit(&bob, &alice_loan, &100),
        Err(Ok(FirebreakError::Unauthorized))
    );
    assert_eq!(
        coord.try_borrow(&bob, &alice_loan, &100),
        Err(Ok(FirebreakError::Unauthorized))
    );
    assert_eq!(
        coord.try_withdraw(&bob, &alice_loan, &100),
        Err(Ok(FirebreakError::Unauthorized))
    );

    // Sweeping an Active (non-quarantined) pod fails with PodNotQuarantined (#12).
    let unreg_liq = Address::generate(&env);
    assert_eq!(
        coord.try_sweep_quarantined(&unreg_liq, &alice_loan),
        Err(Ok(FirebreakError::Unauthorized))
    );
    coord.register_liquidator(&unreg_liq);
    assert_eq!(
        coord.try_sweep_quarantined(&unreg_liq, &alice_loan),
        Err(Ok(FirebreakError::PodNotQuarantined))
    );

    // Registered liquidator lacking SAC authorization cannot sweep a quarantined pod.
    ttbill_admin.set_authorized(&bob_pod, &false);
    ttbill_admin.clawback(&bob_pod, &100);
    coord.reconcile(&bob_loan);
    ttbill_admin.set_authorized(&bob_pod, &true);
    assert!(coord.try_sweep_quarantined(&unreg_liq, &bob_loan).is_err());

    // Wrong-contract CAP-84 MuxedAddress fails with InvalidRepaymentAddress (#10).
    let wrong_muxed = MuxedAddress::new(ttbill_id.clone(), alice_loan);
    assert_eq!(
        coord.try_repay_via_muxed(&alice, &wrong_muxed, &50),
        Err(Ok(FirebreakError::InvalidRepaymentAddress))
    );
}
