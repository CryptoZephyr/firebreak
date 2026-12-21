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

fn next_u64(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

#[test]
fn deterministic_fuzz_zero_contagion_across_64_scenarios() {
    let mut seed: u64 = 0x5EED_F1AE_B4EA_0001;

    for _ in 0..64 {
        let alice_dep = 100 + (next_u64(&mut seed) % 901) as i128;
        let bob_dep = 100 + (next_u64(&mut seed) % 901) as i128;
        let alice_borrow = (next_u64(&mut seed) % ((alice_dep / 2) as u64 + 1)) as i128;
        let bob_borrow = (next_u64(&mut seed) % ((bob_dep / 2) as u64 + 1)) as i128;
        let clawback_amt = 1 + (next_u64(&mut seed) % (bob_dep as u64)) as i128;
        let freeze_before_clawback = (next_u64(&mut seed) & 1) == 1;

        let (env, alice, bob, liquidator, ttbill_id, teur_id, _tusdc_id, coord_id, coord) =
            setup_env();
        let ttbill_admin = StellarAssetClient::new(&env, &ttbill_id);
        let teur_admin = StellarAssetClient::new(&env, &teur_id);
        let ttbill = TokenClient::new(&env, &ttbill_id);
        let sdk = FirebreakClient::new(&env, coord_id.clone());

        let (alice_loan, alice_pod) = sdk.ensure_pod(&alice, &ttbill_id);
        let (bob_loan, bob_pod) = coord.create_pod(&bob, &ttbill_id);
        let (alice_eur_loan, alice_eur_pod) = coord.create_pod(&alice, &teur_id);

        ttbill_admin.set_authorized(&alice_pod, &true);
        ttbill_admin.set_authorized(&bob_pod, &true);
        teur_admin.set_authorized(&alice_eur_pod, &true);

        sdk.deposit_to_pod(&alice, alice_loan, alice_dep);
        coord.deposit(&bob, &bob_loan, &bob_dep);
        coord.deposit(&alice, &alice_eur_loan, &400);

        if alice_borrow > 0 {
            coord.borrow(&alice, &alice_loan, &alice_borrow);
        }
        if bob_borrow > 0 {
            coord.borrow(&bob, &bob_loan, &bob_borrow);
        }

        if freeze_before_clawback {
            ttbill_admin.set_authorized(&bob_pod, &false);
        }
        ttbill_admin.clawback(&bob_pod, &clawback_amt);

        let (delta, status) = sdk.reconcile(bob_loan);
        assert_eq!(delta, clawback_amt);
        assert_eq!(status, PodStatus::Quarantined);

        // Zero contagion: Alice's tTBILL and tEUR pods remain Active with exact balances.
        let alice_pos = coord.position(&alice_loan);
        assert_eq!(alice_pos.status, PodStatus::Active);
        assert_eq!(alice_pos.clawed_back, 0);
        assert_eq!(alice_pos.recorded_collateral, alice_dep);

        let eur_pos = coord.position(&alice_eur_loan);
        assert_eq!(eur_pos.status, PodStatus::Active);
        assert_eq!(eur_pos.clawed_back, 0);
        assert_eq!(eur_pos.recorded_collateral, 400);

        // Alice exits 100% intact after repaying any tUSDC loan via CAP-84 W... address.
        if alice_borrow > 0 {
            let w_alice = MuxedAddress::new(coord_id.clone(), alice_loan);
            coord.repay_via_muxed(&alice, &w_alice, &alice_borrow);
        }
        sdk.release_from_pod(&alice, alice_loan, alice_dep);
        assert_eq!(ttbill.balance(&alice), 1_000);
        assert_eq!(ttbill.balance(&alice_pod), 0);

        // Sticky quarantine holds even after unfreezing Bob's pod for liquidation sweep.
        ttbill_admin.set_authorized(&bob_pod, &true);
        assert_eq!(
            coord.try_deposit(&bob, &bob_loan, &1),
            Err(Ok(FirebreakError::PodQuarantined))
        );
        assert_eq!(
            coord.try_borrow(&bob, &bob_loan, &1),
            Err(Ok(FirebreakError::PodQuarantined))
        );
        assert_eq!(
            coord.try_withdraw(&bob, &bob_loan, &1),
            Err(Ok(FirebreakError::PodQuarantined))
        );

        // Conservation and transparent FirstLossDeficit accounting.
        let swept = coord.sweep_quarantined(&liquidator, &bob_loan);
        let expected_swept = bob_dep - clawback_amt;
        assert_eq!(swept, expected_swept);
        assert_eq!(swept + clawback_amt, bob_dep);

        let expected_deficit = if bob_borrow > expected_swept {
            bob_borrow - expected_swept
        } else {
            0
        };
        assert_eq!(coord.first_loss_deficit(), expected_deficit);

        let bob_final = coord.position(&bob_loan);
        assert_eq!(bob_final.recorded_collateral, 0);
        assert_eq!(bob_final.debt, 0);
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
    coord.register_asset(&custom_sac, &Symbol::new(&env, "tCUST"), &5_000);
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
