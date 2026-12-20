#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, token, Address, Env};

/// Intentionally vulnerable pooled-bucket control contract.
/// All borrowers deposit regulated collateral into this single contract address.
/// Used side by side against Firebreak pods in the Attack Lab to demonstrate
/// freeze contagion and clawback shortfall loss-socialization.

#[contracttype]
#[derive(Clone)]
pub enum VaultKey {
    Asset,
    Balance(Address),
    TotalRecorded,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidAmount = 3,
    InsufficientBalance = 4,
    PoolInsolvent = 5,
}

#[contract]
pub struct PooledVault;

#[contractimpl]
impl PooledVault {
    pub fn initialize(env: Env, asset: Address) -> Result<(), VaultError> {
        if env.storage().instance().has(&VaultKey::Asset) {
            return Err(VaultError::AlreadyInitialized);
        }
        env.storage().instance().set(&VaultKey::Asset, &asset);
        env.storage().instance().set(&VaultKey::TotalRecorded, &0_i128);
        Ok(())
    }

    pub fn deposit(env: Env, user: Address, amount: i128) -> Result<(), VaultError> {
        user.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let asset: Address = env
            .storage()
            .instance()
            .get(&VaultKey::Asset)
            .ok_or(VaultError::NotInitialized)?;

        token::Client::new(&env, &asset).transfer(&user, &env.current_contract_address(), &amount);

        let user_bal: i128 = env
            .storage()
            .persistent()
            .get(&VaultKey::Balance(user.clone()))
            .unwrap_or(0);
        env.storage()
            .persistent()
            .set(&VaultKey::Balance(user), &(user_bal + amount));

        let total: i128 = env
            .storage()
            .instance()
            .get(&VaultKey::TotalRecorded)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&VaultKey::TotalRecorded, &(total + amount));
        Ok(())
    }

    /// Naive pro-rata withdrawal that reproduces pooled-bucket clawback contagion:
    /// if the issuer clawed back tokens from the shared vault, every remaining
    /// depositor receives a reduced pro-rata share.
    pub fn withdraw(env: Env, user: Address, amount: i128) -> Result<i128, VaultError> {
        user.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let asset: Address = env
            .storage()
            .instance()
            .get(&VaultKey::Asset)
            .ok_or(VaultError::NotInitialized)?;
        let user_bal: i128 = env
            .storage()
            .persistent()
            .get(&VaultKey::Balance(user.clone()))
            .unwrap_or(0);
        if amount > user_bal {
            return Err(VaultError::InsufficientBalance);
        }

        let total_recorded: i128 = env
            .storage()
            .instance()
            .get(&VaultKey::TotalRecorded)
            .unwrap_or(0);
        let live_total = token::Client::new(&env, &asset).balance(&env.current_contract_address());
        if total_recorded <= 0 || live_total <= 0 {
            return Err(VaultError::PoolInsolvent);
        }

        // Pro-rata payout when live balance < recorded deposits.
        let payout = if live_total < total_recorded {
            amount * live_total / total_recorded
        } else {
            amount
        };

        env.storage()
            .persistent()
            .set(&VaultKey::Balance(user.clone()), &(user_bal - amount));
        env.storage()
            .instance()
            .set(&VaultKey::TotalRecorded, &(total_recorded - amount));

        token::Client::new(&env, &asset).transfer(&env.current_contract_address(), &user, &payout);
        Ok(payout)
    }

    pub fn balance_of(env: Env, user: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&VaultKey::Balance(user))
            .unwrap_or(0)
    }

    pub fn live_pool_balance(env: Env) -> i128 {
        let asset: Address = env
            .storage()
            .instance()
            .get(&VaultKey::Asset)
            .expect("not initialized");
        token::Client::new(&env, &asset).balance(&env.current_contract_address())
    }

    pub fn total_recorded(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&VaultKey::TotalRecorded)
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test;
