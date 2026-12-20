#![no_std]

use soroban_sdk::{contracterror, contracttype, Address, Env, IntoVal, Symbol};

/// Lifecycle state for a borrower's segregated custody pod.
/// Note: Soroban encodes unit enums as integer discriminants (0, 1, 2) over RPC.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PodStatus {
    /// Pod deployed, awaiting issuer authorization before regulated collateral can enter.
    PendingApproval = 0,
    /// Authorized by issuer/admin and operating normally.
    Active = 1,
    /// Reconcile detected a balance drop (clawback/confiscation); new deposits and borrows locked.
    Quarantined = 2,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FirebreakError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    AssetNotRegistered = 3,
    PodQuarantined = 4,
    PodNotAuthorized = 5,
    PodNotFound = 6,
    InvalidAmount = 7,
    InsufficientCollateral = 8,
    InsufficientLiquidity = 9,
    InvalidRepaymentAddress = 10,
    Unauthorized = 11,
    PodNotQuarantined = 12,
    InvalidLtv = 13,
    InvalidNonce = 14,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetConfig {
    pub asset: Address,
    pub symbol: Symbol,
    /// Maximum loan-to-value in basis points (e.g. 7000 = 70%).
    pub ltv_bps: u32,
    pub active: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PositionInfo {
    pub loan_id: u64,
    pub owner: Address,
    pub asset: Address,
    pub pod: Address,
    pub status: PodStatus,
    pub recorded_collateral: i128,
    pub clawed_back: i128,
    pub debt: i128,
}

/// Minimal 5-call client wrapper for Soroban DeFi protocols integrating Firebreak custody pods.
///
/// The 5 core calls are:
/// - `ensure_pod`
/// - `deposit_to_pod`
/// - `reconcile`
/// - `release_from_pod`
/// - `is_quarantined`
pub struct FirebreakClient<'a> {
    env: &'a Env,
    coordinator: Address,
}

impl<'a> FirebreakClient<'a> {
    pub fn new(env: &'a Env, coordinator: Address) -> Self {
        Self { env, coordinator }
    }

    /// 1. Deploy or ensure a segregated CAP-85 custody pod exists for `(owner, asset)`.
    pub fn ensure_pod(&self, owner: &Address, asset: &Address) -> (u64, Address) {
        self.env.invoke_contract(
            &self.coordinator,
            &Symbol::new(self.env, "create_pod"),
            (owner.clone(), asset.clone()).into_val(self.env),
        )
    }

    /// 2. Deposit regulated SAC collateral into the borrower's segregated pod.
    pub fn deposit_to_pod(&self, owner: &Address, loan_id: u64, amount: i128) {
        self.env.invoke_contract::<()>(
            &self.coordinator,
            &Symbol::new(self.env, "deposit"),
            (owner.clone(), loan_id, amount).into_val(self.env),
        );
    }

    /// 3. Reconcile recorded collateral against live on-chain pod balance.
    /// Returns `(clawed_back_delta, updated_status)`.
    pub fn reconcile(&self, loan_id: u64) -> (i128, PodStatus) {
        self.env.invoke_contract(
            &self.coordinator,
            &Symbol::new(self.env, "reconcile"),
            (loan_id,).into_val(self.env),
        )
    }

    /// 4. Release unencumbered regulated collateral from the pod back to the borrower.
    pub fn release_from_pod(&self, owner: &Address, loan_id: u64, amount: i128) {
        self.env.invoke_contract::<()>(
            &self.coordinator,
            &Symbol::new(self.env, "withdraw"),
            (owner.clone(), loan_id, amount).into_val(self.env),
        );
    }

    /// 5. Check whether a pod is currently quarantined after a clawback/balance shortfall.
    pub fn is_quarantined(&self, loan_id: u64) -> bool {
        let info: PositionInfo = self.env.invoke_contract(
            &self.coordinator,
            &Symbol::new(self.env, "position"),
            (loan_id,).into_val(self.env),
        );
        info.status == PodStatus::Quarantined
    }
}
