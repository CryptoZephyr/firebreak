#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, panic_with_error, Address, Env};
use stellar_tokens::rwa::RWAError;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Verified(Address),
}

/// Minimal on-chain IdentityVerifier contract for FirebreakOzRwa (ERC-3643 / T-REX).
/// `verify_identity(account)` panics with `RWAError::IdentityVerificationFailed` when unverified or revoked.
#[contract]
pub struct FirebreakIdentityVerifier;

#[contractimpl]
impl FirebreakIdentityVerifier {
    pub fn initialize(e: Env, admin: Address) {
        assert!(!e.storage().instance().has(&DataKey::Admin), "already initialized");
        e.storage().instance().set(&DataKey::Admin, &admin);
    }

    pub fn set_verified(e: Env, account: Address, verified: bool, operator: Address) {
        let admin: Address = e
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("not initialized");
        assert!(operator == admin, "unauthorized");
        operator.require_auth();
        e.storage()
            .persistent()
            .set(&DataKey::Verified(account), &verified);
    }

    pub fn is_verified(e: Env, account: Address) -> bool {
        e.storage()
            .persistent()
            .get(&DataKey::Verified(account))
            .unwrap_or(false)
    }

    pub fn verify_identity(e: Env, account: Address) {
        if !Self::is_verified(e.clone(), account) {
            panic_with_error!(&e, RWAError::IdentityVerificationFailed);
        }
    }
}
