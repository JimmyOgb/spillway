import {
  BuiltTx,
  certificate,
  type Data,
  deserializeAddress,
  IFetcher,
  ISubmitter,
  mConStr0,
  mConStr1,
  NetworkInput,
  output,
  resolveScriptHash,
  scriptAddress,
  serializeAddressObj,
  serializeRewardAddress,
  spend,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import {
  aggregatePayoutsByAddress,
  assetToUnit,
  computeWaterfallBreakdown,
  escrowDatumToPlutusData,
  escrowRedeemerApprove,
  escrowRedeemerAutoRelease,
  escrowRedeemerCancelFunded,
  escrowRedeemerRaiseDispute,
  escrowRedeemerResolveDispute,
  escrowRedeemerSubmitDeliverable,
  MIN_ADA_LOVELACE,
  toByteArrayHex,
  waterfallDatumToPlutusData,
  waterfallRedeemerAdminWithdraw,
  waterfallRedeemerDistribute,
} from "./codec.js";
import type {
  AssetClass,
  CredentialSpec,
  EscrowDatum,
  SettlementBreakdown,
  WaterfallConfig,
  WaterfallDatum,
} from "./types.js";

export const LANGUAGE_VERSION = "V3" as const;

export type Blueprint = {
  validators: { title: string; compiledCode: string; hash?: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export type SpillwayValidators = {
  waterfallSplit: string;
  milestoneEscrow: string;
  linearVesting: string;
};

export type SpillwayAddresses = {
  waterfallAddress: string;
  waterfallScriptHash: string;
  waterfallRewardAddress: string;
  milestoneEscrowAddress: string;
  milestoneEscrowScriptHash: string;
  linearVestingAddress: string;
  linearVestingScriptHash: string;
};

export type SpillwayProvider = IFetcher & ISubmitter;

export type SpillwayContractInput = {
  provider: SpillwayProvider;
  network: NetworkInput;
  wallet: TxWallet;
  /** Network ID (0 = testnet/preprod/devnet, 1 = mainnet) for reward address derivation. */
  networkId?: 0 | 1;
};

export type PlutusWithdrawWitness = {
  scriptCbor: string;
  redeemerData?: Data;
};

export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return validator.compiledCode;
}

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

export function getSpillwayValidators(
  blueprint: Blueprint | null = bundledBlueprint,
): SpillwayValidators {
  if (blueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Run `just build` from the root first.",
    );
  }
  return {
    waterfallSplit: findValidator(blueprint, "waterfall_split.spend"),
    milestoneEscrow: findValidator(blueprint, "milestone_escrow.spend"),
    linearVesting: findValidator(blueprint, "linear_vesting.spend"),
  };
}

function buildValueForAsset(
  asset: AssetClass,
  amount: bigint,
  minAda = MIN_ADA_LOVELACE,
): Record<string, bigint> {
  if (!asset.policyId) {
    return { lovelace: amount };
  }
  return {
    lovelace: minAda,
    [assetToUnit(asset)]: amount,
  };
}

function quantityInUtxo(utxo: UTxO, asset: AssetClass): bigint {
  const unit = assetToUnit(asset);
  const found = utxo.output.amount.find((a) => a.unit === unit);
  return found ? BigInt(found.quantity) : 0n;
}

export class SpillwayContract {
  private readonly builder: TxBuilder;
  private readonly wallet: TxWallet;
  private readonly validators: SpillwayValidators;
  private readonly networkId: 0 | 1;

  constructor(input: SpillwayContractInput) {
    this.wallet = input.wallet;
    this.networkId = input.networkId ?? 0;
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
    this.validators = getSpillwayValidators();
  }

  /**
   * Derive all Spillway script addresses and hashes from the bundled blueprint.
   * Pure (no wallet/network calls); safe for frontend read-only inspection.
   */
  getAddresses(
    stakeCredentialHash?: string,
    isStakeScript = false,
  ): SpillwayAddresses {
    const waterfallEnterprise = this.builder.scriptAddress({
      code: this.validators.waterfallSplit,
      version: LANGUAGE_VERSION,
    });
    const waterfallScriptHash =
      deserializeAddress(waterfallEnterprise).scriptHash;

    const milestoneEscrowAddress = this.builder.scriptAddress({
      code: this.validators.milestoneEscrow,
      version: LANGUAGE_VERSION,
    });
    const milestoneEscrowScriptHash =
      deserializeAddress(milestoneEscrowAddress).scriptHash;

    const linearVestingAddress = this.builder.scriptAddress({
      code: this.validators.linearVesting,
      version: LANGUAGE_VERSION,
    });
    const linearVestingScriptHash =
      deserializeAddress(linearVestingAddress).scriptHash;

    const waterfallAddress = stakeCredentialHash
      ? serializeAddressObj(
          scriptAddress(waterfallScriptHash, stakeCredentialHash, isStakeScript),
          this.networkId,
        )
      : waterfallEnterprise;

    return {
      waterfallAddress,
      waterfallScriptHash,
      waterfallRewardAddress: serializeRewardAddress(
        waterfallScriptHash,
        true,
        this.networkId,
      ),
      milestoneEscrowAddress,
      milestoneEscrowScriptHash,
      linearVestingAddress,
      linearVestingScriptHash,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. WaterfallSplit
  // ---------------------------------------------------------------------------

  /** Lock ADA or a native asset into `waterfall_split` with an optional stake credential. */
  createWaterfallVault = async (params: {
    config: WaterfallConfig;
    amount: bigint;
    seniorPaid?: bigint;
    stakeCredentialHash?: string;
  }): Promise<BuiltTx> => {
    const { config, amount, seniorPaid = 0n, stakeCredentialHash } = params;
    const { waterfallAddress } = this.getAddresses(stakeCredentialHash);
    const datum: WaterfallDatum = { config, seniorPaid };

    return this.builder.build(
      [
        output({
          address: waterfallAddress,
          value: buildValueForAsset(config.asset, amount),
          datum: {
            type: "inline",
            data: waterfallDatumToPlutusData(datum),
          },
          label: "waterfallVault",
        }),
      ],
      { payer: this.wallet },
    );
  };

  /**
   * Register the `waterfall_split` reward/withdraw credential on-chain
   * (triggers `publish` via `contracts_library/withdraw_zero`).
   */
  registerWaterfallWithdrawScript = async (): Promise<BuiltTx> => {
    const { waterfallRewardAddress } = this.getAddresses();
    return this.builder.build(
      [
        certificate.stakeRegistration({
          stake: waterfallRewardAddress,
          witness: {
            plutus: {
              code: this.validators.waterfallSplit,
              version: LANGUAGE_VERSION,
            },
            redeemer: { data: "" },
          },
        }),
      ],
      { payer: this.wallet },
    );
  };

  /**
   * Distribute a `waterfall_split` UTxO: Bucket 1 -> Bucket 2 + tagged protocol fee.
   * Automatically creates a continuing UTxO at index 0 if Bucket 1 is only partially filled.
   */
  distributeWaterfall = async (params: {
    vaultUtxo: UTxO;
    datum: WaterfallDatum;
  }): Promise<{ tx: BuiltTx; breakdown: SettlementBreakdown }> => {
    const { vaultUtxo, datum } = params;
    const available = quantityInUtxo(vaultUtxo, datum.config.asset);
    const breakdown = computeWaterfallBreakdown(
      datum.config,
      datum.seniorPaid,
      available,
    );

    const parts: any[] = [
      spend.plutus({
        utxo: vaultUtxo,
        script: {
          code: this.validators.waterfallSplit,
          version: LANGUAGE_VERSION,
        },
        redeemer: { data: waterfallRedeemerDistribute(0) },
        label: "waterfallInput",
      }),
    ];

    if (breakdown.requiresContinuingOutput) {
      const nextDatum: WaterfallDatum = {
        config: datum.config,
        seniorPaid: breakdown.newSeniorPaid,
      };
      parts.push(
        output({
          address: vaultUtxo.output.address,
          value: { lovelace: MIN_ADA_LOVELACE },
          datum: {
            type: "inline",
            data: waterfallDatumToPlutusData(nextDatum),
          },
          label: "continuingWaterfall",
        }),
      );
    }

    if (datum.config.protocolFee > 0n) {
      parts.push(
        output({
          address: datum.config.treasuryAddress,
          value: buildValueForAsset(datum.config.asset, datum.config.protocolFee),
          datum: {
            type: "inline",
            data: toByteArrayHex(datum.config.vaultId),
          },
          label: "protocolFee",
        }),
      );
    }

    const payouts = aggregatePayoutsByAddress(
      datum.config.seniorRecipient,
      breakdown.seniorFill,
      breakdown.juniorPayouts,
    );
    for (const p of payouts) {
      parts.push(
        output({
          address: p.address,
          value: buildValueForAsset(datum.config.asset, p.amount),
        }),
      );
    }

    const tx = await this.builder.build(parts, { payer: this.wallet });
    return { tx, breakdown };
  };

  /** Admin-authorized withdrawal/close via `contracts_library/authorization`. */
  updateOrCloseWaterfall = async (params: {
    vaultUtxo: UTxO;
    datum: WaterfallDatum;
    adminWithdrawWitness?: PlutusWithdrawWitness;
  }): Promise<BuiltTx> => {
    const { vaultUtxo, datum, adminWithdrawWitness } = params;
    const parts: any[] = [
      spend.plutus({
        utxo: vaultUtxo,
        script: {
          code: this.validators.waterfallSplit,
          version: LANGUAGE_VERSION,
        },
        redeemer: { data: waterfallRedeemerAdminWithdraw() },
        label: "waterfallAdminSpend",
      }),
    ];

    if (datum.config.admin.type === "script") {
      if (!adminWithdrawWitness) {
        throw new Error(
          "adminWithdrawWitness is required when config.admin is a Script credential",
        );
      }
      parts.push(
        withdrawal.plutus({
          script: {
            code: adminWithdrawWitness.scriptCbor,
            version: LANGUAGE_VERSION,
          },
          redeemer: { data: adminWithdrawWitness.redeemerData ?? "" },
          amount: 0n,
        }),
      );
    }

    return this.builder.build(parts, { payer: this.wallet });
  };

  // ---------------------------------------------------------------------------
  // 2. MilestoneEscrow
  // ---------------------------------------------------------------------------

  /** Client locks ADA or stablecoin into `milestone_escrow` in `Funded` state. */
  fundMilestone = async (datum: Omit<EscrowDatum, "state">): Promise<BuiltTx> => {
    const { milestoneEscrowAddress } = this.getAddresses();
    const fullDatum: EscrowDatum = { ...datum, state: { tag: "Funded" } };

    return this.builder.build(
      [
        output({
          address: milestoneEscrowAddress,
          value: buildValueForAsset(datum.asset, datum.amount),
          datum: {
            type: "inline",
            data: escrowDatumToPlutusData(fullDatum),
          },
          label: "milestoneEscrow",
        }),
      ],
      { payer: this.wallet },
    );
  };

  /** Agency submits deliverable proof, transitioning `Funded` -> `Submitted`. */
  submitDeliverable = async (params: {
    escrowUtxo: UTxO;
    datum: EscrowDatum;
    proofHash: string;
    nowMs: number;
    agencyWithdrawWitness?: PlutusWithdrawWitness;
  }): Promise<{ tx: BuiltTx; nextDatum: EscrowDatum }> => {
    const { escrowUtxo, datum, proofHash, nowMs, agencyWithdrawWitness } = params;
    // Align to 1s slot boundary so Cardano slot->POSIX conversion matches `now` in Aiken.
    const alignedNowMs = Math.floor(nowMs / 1000) * 1000;
    const disputeDeadline = BigInt(alignedNowMs) + datum.disputeWindowMs;
    const nextDatum: EscrowDatum = {
      ...datum,
      state: { tag: "Submitted", proofHash, disputeDeadline },
    };

    const parts: any[] = [
      spend.plutus({
        utxo: escrowUtxo,
        script: {
          code: this.validators.milestoneEscrow,
          version: LANGUAGE_VERSION,
        },
        redeemer: { data: escrowRedeemerSubmitDeliverable(proofHash, 0) },
        label: "escrowSubmit",
      }),
      output({
        address: escrowUtxo.output.address,
        value: buildValueForAsset(datum.asset, datum.amount),
        datum: {
          type: "inline",
          data: escrowDatumToPlutusData(nextDatum),
        },
        label: "escrowSubmitted",
      }),
      validity({ from: alignedNowMs, until: alignedNowMs + 300_000 }),
    ];

    if (datum.agency.type === "script") {
      if (!agencyWithdrawWitness) {
        throw new Error(
          "agencyWithdrawWitness is required when agency is a Script credential",
        );
      }
      parts.push(
        withdrawal.plutus({
          script: {
            code: agencyWithdrawWitness.scriptCbor,
            version: LANGUAGE_VERSION,
          },
          redeemer: { data: agencyWithdrawWitness.redeemerData ?? "" },
          amount: 0n,
        }),
      );
    }

    const tx = await this.builder.build(parts, { payer: this.wallet });
    return { tx, nextDatum };
  };

  private buildEscrowWaterfallSettlementOutputs(datum: EscrowDatum) {
    const breakdown = computeWaterfallBreakdown(datum.waterfall, 0n, datum.amount);
    const parts: any[] = [];

    if (datum.waterfall.protocolFee > 0n) {
      parts.push(
        output({
          address: datum.waterfall.treasuryAddress,
          value: buildValueForAsset(datum.asset, datum.waterfall.protocolFee),
          datum: {
            type: "inline",
            data: toByteArrayHex(datum.escrowId),
          },
          label: "escrowProtocolFee",
        }),
      );
    }

    const payouts = aggregatePayoutsByAddress(
      datum.waterfall.seniorRecipient,
      breakdown.seniorFill,
      breakdown.juniorPayouts,
    );
    for (const p of payouts) {
      parts.push(
        output({
          address: p.address,
          value: buildValueForAsset(datum.asset, p.amount),
        }),
      );
    }

    return { parts, breakdown };
  }

  /** Client approves deliverable, atomically settling through the Spillway waterfall. */
  approveMilestone = async (params: {
    escrowUtxo: UTxO;
    datum: EscrowDatum;
  }): Promise<{ tx: BuiltTx; breakdown: SettlementBreakdown }> => {
    const { escrowUtxo, datum } = params;
    const { parts: settlementOutputs, breakdown } =
      this.buildEscrowWaterfallSettlementOutputs(datum);

    const tx = await this.builder.build(
      [
        spend.plutus({
          utxo: escrowUtxo,
          script: {
            code: this.validators.milestoneEscrow,
            version: LANGUAGE_VERSION,
          },
          redeemer: { data: escrowRedeemerApprove() },
          label: "escrowApprove",
        }),
        ...settlementOutputs,
      ],
      { payer: this.wallet },
    );

    return { tx, breakdown };
  };

  /**
   * Permissionless release once `nowMs > disputeDeadline`, atomically settling
   * through the Spillway waterfall.
   */
  autoReleaseMilestone = async (params: {
    escrowUtxo: UTxO;
    datum: EscrowDatum;
    nowMs: number;
  }): Promise<{ tx: BuiltTx; breakdown: SettlementBreakdown }> => {
    const { escrowUtxo, datum, nowMs } = params;
    if (datum.state.tag !== "Submitted") {
      throw new Error("Milestone must be in Submitted state for AutoRelease");
    }
    const { parts: settlementOutputs, breakdown } =
      this.buildEscrowWaterfallSettlementOutputs(datum);

    const tx = await this.builder.build(
      [
        spend.plutus({
          utxo: escrowUtxo,
          script: {
            code: this.validators.milestoneEscrow,
            version: LANGUAGE_VERSION,
          },
          redeemer: { data: escrowRedeemerAutoRelease() },
          label: "escrowAutoRelease",
        }),
        ...settlementOutputs,
        validity({ from: nowMs }),
      ],
      { payer: this.wallet },
    );

    return { tx, breakdown };
  };

  /** Client raises a dispute strictly before `disputeDeadline`. */
  raiseDispute = async (params: {
    escrowUtxo: UTxO;
    datum: EscrowDatum;
    nowMs: number;
  }): Promise<{ tx: BuiltTx; nextDatum: EscrowDatum }> => {
    const { escrowUtxo, datum, nowMs } = params;
    if (datum.state.tag !== "Submitted") {
      throw new Error("Milestone must be in Submitted state to raise a dispute");
    }
    const nextDatum: EscrowDatum = { ...datum, state: { tag: "Disputed" } };

    const tx = await this.builder.build(
      [
        spend.plutus({
          utxo: escrowUtxo,
          script: {
            code: this.validators.milestoneEscrow,
            version: LANGUAGE_VERSION,
          },
          redeemer: { data: escrowRedeemerRaiseDispute(0) },
          label: "escrowDispute",
        }),
        output({
          address: escrowUtxo.output.address,
          value: buildValueForAsset(datum.asset, datum.amount),
          datum: {
            type: "inline",
            data: escrowDatumToPlutusData(nextDatum),
          },
          label: "escrowDisputed",
        }),
        validity({ until: nowMs }),
      ],
      { payer: this.wallet },
    );

    return { tx, nextDatum };
  };

  /** Arbiter (2-of-3 quorum) resolves a disputed milestone: release or refund. */
  resolveDispute = async (params: {
    escrowUtxo: UTxO;
    datum: EscrowDatum;
    releaseToAgency: boolean;
    arbiterWithdrawWitness?: PlutusWithdrawWitness;
  }): Promise<BuiltTx> => {
    const { escrowUtxo, datum, releaseToAgency, arbiterWithdrawWitness } = params;
    const parts: any[] = [
      spend.plutus({
        utxo: escrowUtxo,
        script: {
          code: this.validators.milestoneEscrow,
          version: LANGUAGE_VERSION,
        },
        redeemer: { data: escrowRedeemerResolveDispute(releaseToAgency) },
        label: "escrowResolveDispute",
      }),
    ];

    if (releaseToAgency) {
      const { parts: settlementOutputs } =
        this.buildEscrowWaterfallSettlementOutputs(datum);
      parts.push(...settlementOutputs);
    } else {
      parts.push(
        output({
          address: datum.clientAddress,
          value: buildValueForAsset(datum.asset, datum.amount),
          label: "clientRefund",
        }),
      );
    }

    if (datum.arbiter.type === "script") {
      if (!arbiterWithdrawWitness) {
        throw new Error(
          "arbiterWithdrawWitness is required when arbiter is a Script credential",
        );
      }
      parts.push(
        withdrawal.plutus({
          script: {
            code: arbiterWithdrawWitness.scriptCbor,
            version: LANGUAGE_VERSION,
          },
          redeemer: { data: arbiterWithdrawWitness.redeemerData ?? "" },
          amount: 0n,
        }),
      );
    }

    return this.builder.build(parts, { payer: this.wallet });
  };

  /** Client cancels a milestone while still in `Funded` state. */
  cancelFundedMilestone = async (params: {
    escrowUtxo: UTxO;
    datum: EscrowDatum;
  }): Promise<BuiltTx> => {
    const { escrowUtxo, datum } = params;
    return this.builder.build(
      [
        spend.plutus({
          utxo: escrowUtxo,
          script: {
            code: this.validators.milestoneEscrow,
            version: LANGUAGE_VERSION,
          },
          redeemer: { data: escrowRedeemerCancelFunded() },
          label: "escrowCancel",
        }),
        output({
          address: datum.clientAddress,
          value: buildValueForAsset(datum.asset, datum.amount),
          label: "clientRefund",
        }),
      ],
      { payer: this.wallet },
    );
  };

  // ---------------------------------------------------------------------------
  // 3. LinearVesting (contracts_library/vesting/linear)
  // ---------------------------------------------------------------------------

  createLinearVesting = async (params: {
    beneficiary: CredentialSpec;
    locker: CredentialSpec;
    asset: AssetClass;
    total: bigint;
    startTimeMs: number;
    endTimeMs: number;
    recoveryTimeMs: number;
  }): Promise<BuiltTx> => {
    const { linearVestingAddress } = this.getAddresses();
    const datum = mConStr0([
      params.beneficiary.type === "key"
        ? mConStr0([params.beneficiary.hash])
        : mConStr1([params.beneficiary.hash]),
      params.locker.type === "key"
        ? mConStr0([params.locker.hash])
        : mConStr1([params.locker.hash]),
      [mConStr0([params.asset.policyId, params.asset.assetNameHex, params.total])],
      BigInt(params.startTimeMs),
      BigInt(params.endTimeMs),
      BigInt(params.recoveryTimeMs),
    ]);

    return this.builder.build(
      [
        output({
          address: linearVestingAddress,
          value: buildValueForAsset(params.asset, params.total),
          datum: { type: "inline", data: datum },
          label: "linearVesting",
        }),
      ],
      { payer: this.wallet },
    );
  };

  claimLinearVesting = async (params: {
    vestingUtxo: UTxO;
    nowMs: number;
    destinationAddress?: string;
    claimAmount?: bigint;
    asset?: AssetClass;
  }): Promise<BuiltTx> => {
    const { vestingUtxo, nowMs, destinationAddress, claimAmount, asset } = params;
    const parts: any[] = [
      spend.plutus({
        utxo: vestingUtxo,
        script: {
          code: this.validators.linearVesting,
          version: LANGUAGE_VERSION,
        },
        redeemer: { data: mConStr0([]) }, // Claim
        label: "vestingClaim",
      }),
      validity({ from: nowMs }),
    ];

    if (destinationAddress && claimAmount && claimAmount > 0n) {
      parts.push(
        output({
          address: destinationAddress,
          value: buildValueForAsset(
            asset ?? { policyId: "", assetNameHex: "" },
            claimAmount,
          ),
        }),
      );
    }

    return this.builder.build(parts, { payer: this.wallet });
  };
}
