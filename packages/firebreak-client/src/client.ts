import {
  Address,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { deriveRepaymentAddress } from './muxed.js';
import {
  decodeAssetKind,
  decodePodStatus,
  type AssetConfig,
  type FirebreakClientConfig,
  type HealthInfo,
  type PositionInfo,
  type PriceSource,
} from './types.js';

export const DEFAULT_TESTNET_RPC = 'https://soroban-testnet.stellar.org';

/**
 * TypeScript SDK for interacting with Firebreak Protocol 28 & 30 contracts on Stellar.
 */
export class FirebreakClient {
  public readonly coordinatorId: string;
  public readonly rpcUrl: string;
  public readonly networkPassphrase: string;
  public readonly server: rpc.Server;
  private readonly coordinator: Contract;

  constructor(config: FirebreakClientConfig) {
    this.coordinatorId = config.coordinatorId;
    this.rpcUrl = config.rpcUrl;
    this.networkPassphrase = config.networkPassphrase;
    this.server = new rpc.Server(config.rpcUrl);
    this.coordinator = new Contract(config.coordinatorId);
  }

  static testnet(coordinatorId: string, rpcUrl = DEFAULT_TESTNET_RPC): FirebreakClient {
    return new FirebreakClient({
      coordinatorId,
      rpcUrl,
      networkPassphrase: Networks.TESTNET,
      network: 'testnet',
    });
  }

  /**
   * Derive the borrower's CAP-84 `W...` repayment address for `loanId`.
   */
  repaymentAddress(loanId: bigint | number | string): string {
    return deriveRepaymentAddress(this.coordinatorId, loanId);
  }

  // --- Read-only simulation helpers ---

  private async simulateView<T>(op: xdr.Operation): Promise<T> {
    const dummySource = Keypair.random().publicKey();
    const account = new (await import('@stellar/stellar-sdk')).Account(dummySource, '0');
    const tx = new TransactionBuilder(account, {
      fee: '100',
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(op)
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Firebreak view simulation failed: ${sim.error}`);
    }
    const retval = sim.result?.retval;
    if (!retval) {
      throw new Error('Firebreak view simulation returned no value');
    }
    return scValToNative(retval) as T;
  }

  async getPosition(loanId: bigint | number | string): Promise<PositionInfo> {
    const raw = await this.simulateView<Record<string, unknown>>(
      this.coordinator.call('position', nativeToScVal(BigInt(loanId), { type: 'u64' })),
    );
    return {
      loanId: BigInt(raw.loan_id as bigint | number | string),
      owner: String(raw.owner),
      asset: String(raw.asset),
      pod: String(raw.pod),
      status: decodePodStatus(raw.status as number | string | bigint),
      recordedCollateral: BigInt(raw.recorded_collateral as bigint | number | string),
      clawedBack: BigInt(raw.clawed_back as bigint | number | string),
      debt: BigInt(raw.debt as bigint | number | string),
    };
  }

  async getAssetConfig(assetId: string): Promise<AssetConfig> {
    const raw = await this.simulateView<Record<string, unknown>>(
      this.coordinator.call('asset_config', new Address(assetId).toScVal()),
    );
    let priceSource: PriceSource = { kind: 'FixedPar' };
    const ps = raw.price_source;
    if (Array.isArray(ps) && ps[0] === 'Sep40' && ps[1] && typeof ps[1] === 'object') {
      const cfg = ps[1] as Record<string, unknown>;
      priceSource = {
        kind: 'Sep40',
        config: {
          oracle: String(cfg.oracle),
          quoteSymbol: String(cfg.quote_symbol),
          maxAgeSecs: BigInt(cfg.max_age_secs as bigint | number | string),
        },
      };
    }
    return {
      asset: String(raw.asset),
      symbol: String(raw.symbol),
      ltvBps: Number(raw.ltv_bps),
      liquidationLtvBps: Number(raw.liquidation_ltv_bps ?? 7500),
      assetKind: raw.asset_kind !== undefined
        ? decodeAssetKind(raw.asset_kind as number | string | bigint)
        : 'Sac',
      priceSource,
      active: Boolean(raw.active),
    };
  }

  async getHealth(loanId: bigint | number | string): Promise<HealthInfo> {
    const raw = await this.simulateView<Record<string, unknown>>(
      this.coordinator.call('health', nativeToScVal(BigInt(loanId), { type: 'u64' })),
    );
    return {
      collateralUsd: BigInt(raw.collateral_usd as bigint | number | string),
      maxDebt: BigInt(raw.max_debt as bigint | number | string),
      debt: BigInt(raw.debt as bigint | number | string),
      oraclePrice: BigInt(raw.oracle_price as bigint | number | string),
      oracleDecimals: Number(raw.oracle_decimals),
      oracleTimestamp: BigInt(raw.oracle_timestamp as bigint | number | string),
      isStale: Boolean(raw.is_stale),
      healthy: Boolean(raw.healthy),
    };
  }

  async getPoolCashBalance(): Promise<bigint> {
    const raw = await this.simulateView<bigint | number | string>(
      this.coordinator.call('pool_cash_balance'),
    );
    return BigInt(raw);
  }

  async getFirstLossDeficit(): Promise<bigint> {
    const raw = await this.simulateView<bigint | number | string>(
      this.coordinator.call('first_loss_deficit'),
    );
    return BigInt(raw);
  }

  async getUpgradeNonce(): Promise<bigint> {
    const raw = await this.simulateView<bigint | number | string>(
      this.coordinator.call('upgrade_nonce'),
    );
    return BigInt(raw);
  }

  async getPodVersion(podId: string): Promise<number> {
    const pod = new Contract(podId);
    const raw = await this.simulateView<number | bigint>(pod.call('version'));
    return Number(raw);
  }

  async getPodBalance(podId: string): Promise<bigint> {
    const pod = new Contract(podId);
    const raw = await this.simulateView<bigint | number | string>(pod.call('balance'));
    return BigInt(raw);
  }

  // --- Unsigned operation builders (ready for Varial or server signers) ---

  buildCreatePodOp(owner: string, assetId: string): xdr.Operation {
    return this.coordinator.call(
      'create_pod',
      new Address(owner).toScVal(),
      new Address(assetId).toScVal(),
    );
  }

  buildAuthorizePodOp(loanId: bigint | number | string): xdr.Operation {
    return this.coordinator.call(
      'authorize_pod',
      nativeToScVal(BigInt(loanId), { type: 'u64' }),
    );
  }

  buildDepositOp(owner: string, loanId: bigint | number | string, amount: bigint): xdr.Operation {
    return this.coordinator.call(
      'deposit',
      new Address(owner).toScVal(),
      nativeToScVal(BigInt(loanId), { type: 'u64' }),
      nativeToScVal(amount, { type: 'i128' }),
    );
  }

  buildBorrowOp(owner: string, loanId: bigint | number | string, amount: bigint): xdr.Operation {
    return this.coordinator.call(
      'borrow',
      new Address(owner).toScVal(),
      nativeToScVal(BigInt(loanId), { type: 'u64' }),
      nativeToScVal(amount, { type: 'i128' }),
    );
  }

  buildRepayViaMuxedOp(payer: string, loanId: bigint | number | string, amount: bigint): xdr.Operation {
    const wAddress = this.repaymentAddress(loanId);
    return this.coordinator.call(
      'repay_via_muxed',
      new Address(payer).toScVal(),
      new Address(wAddress).toScVal(),
      nativeToScVal(amount, { type: 'i128' }),
    );
  }

  buildReconcileOp(loanId: bigint | number | string): xdr.Operation {
    return this.coordinator.call(
      'reconcile',
      nativeToScVal(BigInt(loanId), { type: 'u64' }),
    );
  }

  buildWithdrawOp(owner: string, loanId: bigint | number | string, amount: bigint): xdr.Operation {
    return this.coordinator.call(
      'withdraw',
      new Address(owner).toScVal(),
      nativeToScVal(BigInt(loanId), { type: 'u64' }),
      nativeToScVal(amount, { type: 'i128' }),
    );
  }

  buildPinToWasmOp(podId: string, wasmHashHex: string): xdr.Operation {
    const clean = wasmHashHex.replace(/^0x/, '');
    return new Contract(podId).call(
      'pin_to_wasm',
      nativeToScVal(Buffer.from(clean, 'hex'), { type: 'bytes' }),
    );
  }

  buildUpgradeFleetOp(
    newWasmHashHex: string,
    nonce: bigint | number,
    mlDsaSignature: Uint8Array,
  ): xdr.Operation {
    const clean = newWasmHashHex.replace(/^0x/, '');
    return this.coordinator.call(
      'upgrade_pod_fleet',
      nativeToScVal(Buffer.from(clean, 'hex'), { type: 'bytes' }),
      nativeToScVal(BigInt(nonce), { type: 'u64' }),
      nativeToScVal(Buffer.from(mlDsaSignature), { type: 'bytes' }),
    );
  }

  buildSweepQuarantinedOp(liquidator: string, loanId: bigint | number | string): xdr.Operation {
    return this.coordinator.call(
      'sweep_quarantined',
      new Address(liquidator).toScVal(),
      nativeToScVal(BigInt(loanId), { type: 'u64' }),
    );
  }

  buildLiquidateUndercollateralizedOp(
    liquidator: string,
    loanId: bigint | number | string,
  ): xdr.Operation {
    return this.coordinator.call(
      'liquidate_undercollateralized',
      new Address(liquidator).toScVal(),
      nativeToScVal(BigInt(loanId), { type: 'u64' }),
    );
  }
}
