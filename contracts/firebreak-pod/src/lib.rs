#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, token, Address, BytesN, Env};

/// Instance storage keys. Layout MUST remain identical across pod Wasm versions
/// so CAP-85 ExternalRef fleet upgrades stay storage-compatible.
#[contracttype]
#[derive(Clone)]
pub enum PodKey {
    Coordinator,
    Owner,
    Asset,
}

#[contract]
pub struct FirebreakPod;

#[contractimpl]
impl FirebreakPod {
    pub fn __constructor(env: Env, coordinator: Address, owner: Address, asset: Address) {
        env.storage().instance().set(&PodKey::Coordinator, &coordinator);
        env.storage().instance().set(&PodKey::Owner, &owner);
        env.storage().instance().set(&PodKey::Asset, &asset);
    }

    /// Release regulated collateral held by this pod. Only the Coordinator may invoke this.
    pub fn release(env: Env, to: Address, amount: i128) {
        let coordinator: Address = env
            .storage()
            .instance()
            .get(&PodKey::Coordinator)
            .expect("missing coordinator");
        coordinator.require_auth();

        let asset: Address = env
            .storage()
            .instance()
            .get(&PodKey::Asset)
            .expect("missing asset");
        token::Client::new(&env, &asset).transfer(&env.current_contract_address(), &to, &amount);
    }

    /// Owner-only opt-out from the Coordinator's CAP-85 ExternalRef fleet tag.
    /// Converts this pod permanently to an immutable Wasm contract instance.
    pub fn pin_to_wasm(env: Env, wasm_hash: BytesN<32>) {
        let owner: Address = env
            .storage()
            .instance()
            .get(&PodKey::Owner)
            .expect("missing owner");
        owner.require_auth();
        env.deployer()
            .update_current_contract(soroban_sdk::ContractExecutable::Wasm(wasm_hash));
    }

    pub fn balance(env: Env) -> i128 {
        let asset: Address = env
            .storage()
            .instance()
            .get(&PodKey::Asset)
            .expect("missing asset");
        token::Client::new(&env, &asset).balance(&env.current_contract_address())
    }

    pub fn coordinator(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&PodKey::Coordinator)
            .expect("missing coordinator")
    }

    pub fn owner(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&PodKey::Owner)
            .expect("missing owner")
    }

    pub fn asset(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&PodKey::Asset)
            .expect("missing asset")
    }

    /// Build-time version stamp used to verify CAP-85 fleet upgrades vs pinned pods.
    pub fn version(_env: Env) -> u32 {
        match option_env!("POD_VERSION") {
            Some("2") => 2,
            Some("3") => 3,
            _ => 1,
        }
    }
}
