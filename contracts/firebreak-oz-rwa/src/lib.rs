#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, panic_with_error, symbol_short, Address, Env, IntoVal,
    String, Symbol,
};
use stellar_tokens::rwa::RWAError;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    IdentityVerifier,
    Decimals,
    Name,
    Symbol,
    Balance(Address),
    Frozen(Address),
    FrozenTokens(Address),
    Allowance(Address, Address),
}

/// Real ERC-3643 / T-REX RWA token contract aligned with OpenZeppelin `stellar-tokens` v0.8.0.
/// Exposes the exact ABI checked by Firebreak Coordinator under `AssetKind::OzRwa`:
/// - `transfer`, `balance` (SEP-41)
/// - `is_frozen`, `get_frozen_tokens`, `identity_verifier`
/// - `set_address_frozen`, `freeze_partial_tokens`, `unfreeze_partial_tokens`, `forced_transfer`
#[contract]
pub struct FirebreakOzRwa;

#[contractimpl]
impl FirebreakOzRwa {
    pub fn initialize(
        e: Env,
        admin: Address,
        identity_verifier: Address,
        decimals: u32,
        name: String,
        symbol: String,
    ) {
        assert!(!e.storage().instance().has(&DataKey::Admin), "already initialized");
        e.storage().instance().set(&DataKey::Admin, &admin);
        e.storage()
            .instance()
            .set(&DataKey::IdentityVerifier, &identity_verifier);
        e.storage().instance().set(&DataKey::Decimals, &decimals);
        e.storage().instance().set(&DataKey::Name, &name);
        e.storage().instance().set(&DataKey::Symbol, &symbol);
    }

    // --- SEP-41 / Metadata ---

    pub fn decimals(e: Env) -> u32 {
        e.storage().instance().get(&DataKey::Decimals).unwrap_or(7)
    }

    pub fn name(e: Env) -> String {
        e.storage()
            .instance()
            .get(&DataKey::Name)
            .unwrap_or_else(|| String::from_str(&e, "RWA Gold"))
    }

    pub fn symbol(e: Env) -> String {
        e.storage()
            .instance()
            .get(&DataKey::Symbol)
            .unwrap_or_else(|| String::from_str(&e, "rwaXAU"))
    }

    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage()
            .persistent()
            .get(&DataKey::Balance(id))
            .unwrap_or(0)
    }

    pub fn allowance(e: Env, from: Address, spender: Address) -> i128 {
        e.storage()
            .persistent()
            .get(&DataKey::Allowance(from, spender))
            .unwrap_or(0)
    }

    pub fn approve(e: Env, from: Address, spender: Address, amount: i128, _expiration_ledger: u32) {
        from.require_auth();
        assert!(amount >= 0, "negative amount");
        e.storage()
            .persistent()
            .set(&DataKey::Allowance(from, spender), &amount);
    }

    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        Self::check_transferable(&e, &from, &to, amount);
        Self::move_balance(&e, &from, &to, amount);
    }

    pub fn transfer_from(e: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        let allowed = Self::allowance(e.clone(), from.clone(), spender.clone());
        assert!(allowed >= amount, "insufficient allowance");
        Self::check_transferable(&e, &from, &to, amount);
        e.storage()
            .persistent()
            .set(&DataKey::Allowance(from.clone(), spender), &(allowed - amount));
        Self::move_balance(&e, &from, &to, amount);
    }

    // --- OpenZeppelin v0.8.0 ERC-3643 / T-REX Compliance Interface ---

    pub fn identity_verifier(e: Env) -> Address {
        e.storage()
            .instance()
            .get(&DataKey::IdentityVerifier)
            .expect("verifier not set")
    }

    pub fn set_identity_verifier(e: Env, verifier: Address, operator: Address) {
        Self::require_admin(&e, &operator);
        e.storage()
            .instance()
            .set(&DataKey::IdentityVerifier, &verifier);
    }

    pub fn is_frozen(e: Env, user_address: Address) -> bool {
        e.storage()
            .persistent()
            .get(&DataKey::Frozen(user_address))
            .unwrap_or(false)
    }

    pub fn get_frozen_tokens(e: Env, user_address: Address) -> i128 {
        e.storage()
            .persistent()
            .get(&DataKey::FrozenTokens(user_address))
            .unwrap_or(0)
    }

    pub fn mint(e: Env, to: Address, amount: i128, operator: Address) {
        Self::require_admin(&e, &operator);
        assert!(amount > 0, "invalid amount");
        Self::verify_identity(&e, &to);
        let next = Self::balance(e.clone(), to.clone()) + amount;
        e.storage().persistent().set(&DataKey::Balance(to), &next);
    }

    pub fn set_address_frozen(e: Env, user_address: Address, freeze: bool, operator: Address) {
        Self::require_admin(&e, &operator);
        e.storage()
            .persistent()
            .set(&DataKey::Frozen(user_address), &freeze);
    }

    pub fn freeze_partial_tokens(e: Env, user_address: Address, amount: i128, operator: Address) {
        Self::require_admin(&e, &operator);
        assert!(amount >= 0, "invalid amount");
        let bal = Self::balance(e.clone(), user_address.clone());
        if amount > bal {
            panic_with_error!(&e, RWAError::InsufficientBalance);
        }
        e.storage()
            .persistent()
            .set(&DataKey::FrozenTokens(user_address), &amount);
    }

    pub fn unfreeze_partial_tokens(e: Env, user_address: Address, amount: i128, operator: Address) {
        Self::require_admin(&e, &operator);
        assert!(amount >= 0, "invalid amount");
        let cur = Self::get_frozen_tokens(e.clone(), user_address.clone());
        let next = if amount >= cur { 0 } else { cur - amount };
        e.storage()
            .persistent()
            .set(&DataKey::FrozenTokens(user_address), &next);
    }

    /// Issuer forced transfer (ERC-3643 clawback/seizure) bypassing freeze and identity checks on `from`.
    pub fn forced_transfer(e: Env, from: Address, to: Address, amount: i128, operator: Address) {
        Self::require_admin(&e, &operator);
        assert!(amount > 0, "invalid amount");
        let bal = Self::balance(e.clone(), from.clone());
        if bal < amount {
            panic_with_error!(&e, RWAError::InsufficientBalance);
        }
        Self::move_balance(&e, &from, &to, amount);
    }

    // --- Internal helpers ---

    fn require_admin(e: &Env, operator: &Address) {
        let admin: Address = e
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("not initialized");
        assert!(operator == &admin, "unauthorized operator");
        operator.require_auth();
    }

    fn verify_identity(e: &Env, account: &Address) {
        let verifier = Self::identity_verifier(e.clone());
        e.invoke_contract::<()>(
            &verifier,
            &Symbol::new(e, "verify_identity"),
            (account.clone(),).into_val(e),
        );
    }

    fn check_transferable(e: &Env, from: &Address, to: &Address, amount: i128) {
        assert!(amount > 0, "invalid amount");
        if Self::is_frozen(e.clone(), from.clone()) {
            panic_with_error!(e, RWAError::AddressFrozen);
        }
        if Self::is_frozen(e.clone(), to.clone()) {
            panic_with_error!(e, RWAError::AddressFrozen);
        }
        let bal = Self::balance(e.clone(), from.clone());
        let frozen = Self::get_frozen_tokens(e.clone(), from.clone());
        let free = bal - frozen;
        if free < amount {
            panic_with_error!(e, RWAError::InsufficientFreeTokens);
        }
        Self::verify_identity(e, from);
        Self::verify_identity(e, to);
        e.events()
            .publish((symbol_short!("rwa_xfer"), from.clone(), to.clone()), amount);
    }

    fn move_balance(e: &Env, from: &Address, to: &Address, amount: i128) {
        let from_bal = Self::balance(e.clone(), from.clone());
        assert!(from_bal >= amount, "insufficient balance");
        e.storage()
            .persistent()
            .set(&DataKey::Balance(from.clone()), &(from_bal - amount));
        let to_bal = Self::balance(e.clone(), to.clone());
        e.storage()
            .persistent()
            .set(&DataKey::Balance(to.clone()), &(to_bal + amount));
    }
}
