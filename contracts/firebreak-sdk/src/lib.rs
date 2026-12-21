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
    /// Reconcile detected a compliance event (freeze, partial freeze, KYC revocation, clawback, or forced transfer).
    Quarantined = 2,
}

/// Regulated asset compliance rail.
/// - `Sac`: classic regulated Stellar Asset Contract (`authorized()` + `clawback()`).
/// - `OzRwa`: OpenZeppelin ERC-3643 / T-REX RWA token (`is_frozen`, `get_frozen_tokens`, `verify_identity`, `forced_transfer`).
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AssetKind {
    Sac = 0,
    OzRwa = 1,
}

/// SEP-40 asset identifier matching Reflector (Testnet) and RedStone (Mainnet).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Sep40Asset {
    Stellar(Address),
    Other(Symbol),
}

/// SEP-40 price quote returned by `lastprice(asset)`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sep40PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// Configuration for a SEP-40 oracle feed.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sep40Config {
    pub oracle: Address,
    pub quote_symbol: Symbol,
    pub max_age_secs: u64,
}

/// Pricing rail for a registered collateral asset.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PriceSource {
    FixedPar,
    Sep40(Sep40Config),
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
    StaleOraclePrice = 15,
    InvalidOraclePrice = 16,
    PositionHealthy = 17,
    ArithmeticOverflow = 18,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetConfig {
    pub asset: Address,
    pub symbol: Symbol,
    /// Maximum borrow loan-to-value in basis points (e.g. 5000 = 50%).
    pub ltv_bps: u32,
    /// Price-drop liquidation threshold in basis points (e.g. 7500 = 75%).
    pub liquidation_ltv_bps: u32,
    pub asset_kind: AssetKind,
    pub price_source: PriceSource,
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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HealthInfo {
    pub collateral_usd: i128,
    pub max_debt: i128,
    pub debt: i128,
    pub oracle_price: i128,
    pub oracle_decimals: u32,
    pub oracle_timestamp: u64,
    pub is_stale: bool,
    pub healthy: bool,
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

    /// 2. Deposit regulated collateral into the borrower's segregated pod.
    pub fn deposit_to_pod(&self, owner: &Address, loan_id: u64, amount: i128) {
        self.env.invoke_contract::<()>(
            &self.coordinator,
            &Symbol::new(self.env, "deposit"),
            (owner.clone(), loan_id, amount).into_val(self.env),
        );
    }

    /// 3. Reconcile recorded collateral against live on-chain pod balance and compliance state.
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

    /// 5. Check whether a pod is currently quarantined after a compliance event.
    pub fn is_quarantined(&self, loan_id: u64) -> bool {
        let info: PositionInfo = self.env.invoke_contract(
            &self.coordinator,
            &Symbol::new(self.env, "position"),
            (loan_id,).into_val(self.env),
        );
        info.status == PodStatus::Quarantined
    }
}
