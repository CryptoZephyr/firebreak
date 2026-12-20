#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::Address as _,
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};

#[test]
fn pooled_vault_socializes_clawback_loss_across_borrowers() {
    let env = Env::default();
    env.mock_all_auths();

    let issuer = Address::generate(&env);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(issuer.clone());
    sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::ClawbackEnabledFlag);
    let asset_id = sac.address();
    let sac_admin = StellarAssetClient::new(&env, &asset_id);
    let token = TokenClient::new(&env, &asset_id);

    sac_admin.mint(&alice, &1_000);
    sac_admin.mint(&bob, &1_000);

    let vault_id = env.register(PooledVault, ());
    let vault = PooledVaultClient::new(&env, &vault_id);
    vault.initialize(&asset_id);

    vault.deposit(&alice, &500);
    vault.deposit(&bob, &500);
    assert_eq!(vault.live_pool_balance(), 1_000);

    // Issuer claws back 400 from the shared bucket due to Bob.
    sac_admin.clawback(&vault_id, &400);
    assert_eq!(vault.live_pool_balance(), 600);

    // Alice withdraws her 500 deposit but only receives 300 (40% haircut).
    let payout = vault.withdraw(&alice, &500);
    assert_eq!(payout, 300);
    assert_eq!(token.balance(&alice), 800);
}
