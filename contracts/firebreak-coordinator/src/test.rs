#![cfg(test)]

use super::*;
use firebreak_sdk::{FirebreakClient, FirebreakError, PodStatus};
use soroban_sdk::{
    testutils::{Address as _, MuxedAddress as _},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, MuxedAddress, String, Symbol,
};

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

    let admin = Address::generate(&env);
    let issuer = Address::generate(&env);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    let liquidator = Address::generate(&env);

    // Regulated collateral SACs (tTBILL fund sim + tEUR stablecoin sim)
    let ttbill_sac = env.register_stellar_asset_contract_v2(issuer.clone());
    ttbill_sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RequiredFlag);
    ttbill_sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    ttbill_sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::ClawbackEnabledFlag);
    let ttbill_id = ttbill_sac.address();

    let teur_sac = env.register_stellar_asset_contract_v2(issuer.clone());
    teur_sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RequiredFlag);
    teur_sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    teur_sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::ClawbackEnabledFlag);
    let teur_id = teur_sac.address();

    // Unrestricted settlement cash SAC (tUSDC)
    let tusdc_id = env.register_stellar_asset_contract_v2(issuer.clone()).address();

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

    // Upload the pod Wasm into the local test ledger so CAP-85 ExternalRef can resolve it.
    let pod_wasm = include_bytes!(
        "../../../target/wasm32v1-none/v1/firebreak_pod.wasm"
    );
    let wasm_hash: BytesN<32> = env.deployer().upload_contract_wasm(pod_wasm.as_slice());

    // Placeholder 1312-byte ML-DSA-44 key for unit tests (real ML-DSA-44 verified on Testnet in demo.mjs).
    let ml_dsa_pk = BytesN::from_array(&env, &[7u8; 1312]);
    coord.initialize(
        &admin,
        &tusdc_id,
        &wasm_hash,
        &String::from_str(&env, "FIREBREAK_POD"),
        &ml_dsa_pk,
    );

    // Seed shared tUSDC cash pool on the Coordinator
    tusdc_admin.mint(&coord_id, &5_000);

    // Register both regulated collateral assets at 50% demo LTV (matching Notion specs).
    coord.register_asset(&ttbill_id, &Symbol::new(&env, "tTBILL"), &5_000);
    coord.register_asset(&teur_id, &Symbol::new(&env, "tEUR"), &5_000);
    coord.register_liquidator(&liquidator);

    let static_coord: FirebreakCoordinatorClient<'static> =
        unsafe { core::mem::transmute(coord) };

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

    // Use the 5-call FirebreakClient SDK wrapper for Alice's tTBILL pod.
    let sdk = FirebreakClient::new(&env, coord_id.clone());
    let (alice_loan, alice_pod) = sdk.ensure_pod(&alice, &ttbill_id);
    let (bob_loan, bob_pod) = coord.create_pod(&bob, &ttbill_id);
    let (alice_eur_loan, alice_eur_pod) = coord.create_pod(&alice, &teur_id);
    let teur_admin = StellarAssetClient::new(&env, &teur_id);

    // Pre-authorization deposit MUST fail cleanly with PodNotAuthorized (#5).
    assert_eq!(
        coord.try_deposit(&alice, &alice_loan, &500),
        Err(Ok(FirebreakError::PodNotAuthorized))
    );
    assert_eq!(coord.position(&alice_loan).status, PodStatus::PendingApproval);

    // Issuer authorizes the three pods on regulated SACs; reconcile auto-transitions PendingApproval -> Active.
    ttbill_admin.set_authorized(&alice_pod, &true);
    ttbill_admin.set_authorized(&bob_pod, &true);
    teur_admin.set_authorized(&alice_eur_pod, &true);

    // Deposit regulated collateral into segregated pods (reconcile_inner activates pods automatically).
    sdk.deposit_to_pod(&alice, alice_loan, 500);
    coord.deposit(&bob, &bob_loan, &500);
    coord.deposit(&alice, &alice_eur_loan, &400);
    assert_eq!(teur.balance(&alice), 600);

    // 50% demo LTV cap: borrowing 251 against 500 MUST fail with InsufficientCollateral (#8).
    assert_eq!(
        coord.try_borrow(&bob, &bob_loan, &251),
        Err(Ok(FirebreakError::InsufficientCollateral))
    );

    // Alice borrows 200 tUSDC against tTBILL; Bob borrows 250 tUSDC (exact 50% LTV).
    coord.borrow(&alice, &alice_loan, &200);
    coord.borrow(&bob, &bob_loan, &250);
    assert_eq!(tusdc.balance(&alice), 200);
    assert_eq!(tusdc.balance(&bob), 250);

    // Plain C... repayment address (missing CAP-84 muxed id) MUST be refused (#10).
    let plain_target = MuxedAddress::from(&coord_id);
    assert_eq!(
        coord.try_repay_via_muxed(&alice, &plain_target, &200),
        Err(Ok(FirebreakError::InvalidRepaymentAddress))
    );

    // Valid CAP-84 W... address repays Alice's debt into the single shared cash pool.
    let w_alice = MuxedAddress::new(coord_id.clone(), alice_loan);
    let paid_loan = coord.repay_via_muxed(&alice, &w_alice, &200);
    assert_eq!(paid_loan, alice_loan);
    assert_eq!(coord.position(&alice_loan).debt, 0);
    assert_eq!(coord.pool_cash_balance(), 4_750);

    // Freeze-only check: freezing Bob's pod flips Bob to Quarantined via reconcile BEFORE any clawback.
    ttbill_admin.set_authorized(&bob_pod, &false);
    let (freeze_delta, freeze_status) = sdk.reconcile(bob_loan);
    assert_eq!(freeze_delta, 0);
    assert_eq!(freeze_status, PodStatus::Quarantined);
    assert!(sdk.is_quarantined(bob_loan));
    assert!(!sdk.is_quarantined(alice_loan));

    // Issuer claws back 400 tTBILL strictly from Bob's pod while frozen.
    ttbill_admin.clawback(&bob_pod, &400);
    let (delta, status) = sdk.reconcile(bob_loan);
    assert_eq!(delta, 400);
    assert_eq!(status, PodStatus::Quarantined);

    // Unfreezing Bob's pod for liquidation MUST keep Bob sticky Quarantined (#4).
    ttbill_admin.set_authorized(&bob_pod, &true);
    assert_eq!(
        coord.try_deposit(&bob, &bob_loan, &100),
        Err(Ok(FirebreakError::PodQuarantined))
    );

    // Alice withdraws ALL 500 tTBILL intact from her segregated pod.
    sdk.release_from_pod(&alice, alice_loan, 500);
    assert_eq!(ttbill.balance(&alice), 1_000);
    assert_eq!(ttbill.balance(&alice_pod), 0);

    // Authorized liquidator sweeps Bob's remaining 100 tTBILL and books 150 deficit.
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

    // Expected nonce is 1; passing 2 or 0 MUST fail with InvalidNonce (#14).
    assert_eq!(
        coord.try_upgrade_pod_fleet(&new_hash, &2, &fake_sig),
        Err(Ok(FirebreakError::InvalidNonce))
    );
    assert_eq!(
        coord.try_upgrade_pod_fleet(&new_hash, &0, &fake_sig),
        Err(Ok(FirebreakError::InvalidNonce))
    );
}
