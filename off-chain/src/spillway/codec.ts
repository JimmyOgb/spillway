import {
  deserializeAddress,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  stringToHex,
} from "@meshsdk/core";

import type {
  AssetClass,
  CredentialSpec,
  EscrowDatum,
  EscrowState,
  JuniorPayout,
  SettlementBreakdown,
  WaterfallConfig,
  WaterfallDatum,
} from "./types.js";

export const MIN_ADA_LOVELACE = 2_000_000n;
export const TOTAL_BPS = 10_000n;

export const ADA_ASSET: AssetClass = { policyId: "", assetNameHex: "" };

/** Convert a UTF-8 string to hex if it is not already an even-length hex string. */
export function toByteArrayHex(input: string): string {
  if (/^[0-9a-fA-F]*$/.test(input) && input.length % 2 === 0 && input.length > 0) {
    return input.toLowerCase();
  }
  return stringToHex(input);
}

/** Convert an asset class to Mesh's unit string ("lovelace" or policyId + assetNameHex). */
export function assetToUnit(asset: AssetClass): string {
  if (!asset.policyId) return "lovelace";
  return `${asset.policyId}${asset.assetNameHex}`;
}

export function credentialFromAddress(bech32: string): CredentialSpec {
  const parsed = deserializeAddress(bech32);
  if (parsed.pubKeyHash) {
    return { type: "key", hash: parsed.pubKeyHash };
  }
  if (parsed.scriptHash) {
    return { type: "script", hash: parsed.scriptHash };
  }
  throw new Error(`Address has no payment credential: ${bech32}`);
}

export function credentialToPlutusData(cred: CredentialSpec) {
  return cred.type === "key" ? mConStr0([cred.hash]) : mConStr1([cred.hash]);
}

export function addressToPlutusData(bech32: string) {
  const parsed = deserializeAddress(bech32);
  const payment = parsed.pubKeyHash
    ? mConStr0([parsed.pubKeyHash])
    : mConStr1([parsed.scriptHash]);

  let stake: ReturnType<typeof mConStr0> | ReturnType<typeof mConStr1>;
  if (parsed.stakeCredentialHash) {
    stake = mConStr0([mConStr0([mConStr0([parsed.stakeCredentialHash])])]);
  } else if (parsed.stakeScriptCredentialHash) {
    stake = mConStr0([mConStr0([mConStr1([parsed.stakeScriptCredentialHash])])]);
  } else {
    stake = mConStr1([]);
  }

  return mConStr0([payment, stake]);
}

export function assetClassToPlutusData(asset: AssetClass) {
  return mConStr0([asset.policyId, asset.assetNameHex]);
}

export function waterfallConfigToPlutusData(config: WaterfallConfig) {
  validateWaterfallConfig(config);
  return mConStr0([
    toByteArrayHex(config.vaultId),
    credentialToPlutusData(config.admin),
    assetClassToPlutusData(config.asset),
    addressToPlutusData(config.seniorRecipient),
    config.seniorCap,
    config.juniorSplits.map((s) =>
      mConStr0([addressToPlutusData(s.recipient), BigInt(s.bps)]),
    ),
    config.protocolFee,
    addressToPlutusData(config.treasuryAddress),
  ]);
}

export function waterfallDatumToPlutusData(datum: WaterfallDatum) {
  return mConStr0([
    waterfallConfigToPlutusData(datum.config),
    datum.seniorPaid,
  ]);
}

export function waterfallRedeemerDistribute(outIx: number) {
  return mConStr0([BigInt(outIx)]);
}

export function waterfallRedeemerAdminWithdraw() {
  return mConStr1([]);
}

export function escrowStateToPlutusData(state: EscrowState) {
  switch (state.tag) {
    case "Funded":
      return mConStr0([]);
    case "Submitted":
      return mConStr1([toByteArrayHex(state.proofHash), state.disputeDeadline]);
    case "Disputed":
      return mConStr2([]);
  }
}

export function escrowDatumToPlutusData(datum: EscrowDatum) {
  return mConStr0([
    toByteArrayHex(datum.escrowId),
    credentialToPlutusData(datum.client),
    addressToPlutusData(datum.clientAddress),
    credentialToPlutusData(datum.agency),
    credentialToPlutusData(datum.arbiter),
    assetClassToPlutusData(datum.asset),
    datum.amount,
    datum.disputeWindowMs,
    waterfallConfigToPlutusData(datum.waterfall),
    escrowStateToPlutusData(datum.state),
  ]);
}

export function escrowRedeemerSubmitDeliverable(proofHash: string, outIx: number) {
  return mConStr0([toByteArrayHex(proofHash), BigInt(outIx)]);
}

export function escrowRedeemerApprove() {
  return mConStr1([]);
}

export function escrowRedeemerAutoRelease() {
  return mConStr2([]);
}

export function escrowRedeemerRaiseDispute(outIx: number) {
  return mConStr3([BigInt(outIx)]);
}

export function escrowRedeemerResolveDispute(releaseToAgency: boolean) {
  return mConStr(4, [releaseToAgency ? mConStr1([]) : mConStr0([])]);
}

export function escrowRedeemerCancelFunded() {
  return mConStr(5, []);
}

export function validateWaterfallConfig(config: WaterfallConfig): void {
  if (config.seniorCap < 0n) {
    throw new Error("seniorCap must be non-negative");
  }
  if (config.protocolFee < 0n) {
    throw new Error("protocolFee must be non-negative");
  }
  if (config.juniorSplits.length < 1 || config.juniorSplits.length > 5) {
    throw new Error("juniorSplits must have between 1 and 5 recipients");
  }
  let sum = 0;
  for (const s of config.juniorSplits) {
    if (!Number.isInteger(s.bps) || s.bps <= 0) {
      throw new Error(`juniorSplit bps must be a positive integer, got ${s.bps}`);
    }
    sum += s.bps;
  }
  if (sum !== 10_000) {
    throw new Error(`juniorSplits bps must sum to 10000, got ${sum}`);
  }
}

/**
 * Exact off-chain mirror of `on-chain/lib/spillway/waterfall_logic.ak`.
 * Computes Bucket 1 fill, Bucket 2 overflow splits with deterministic dust
 * assigned to index 0, and whether a continuing output is required.
 */
export function computeWaterfallBreakdown(
  config: WaterfallConfig,
  seniorPaid: bigint,
  available: bigint,
): SettlementBreakdown {
  validateWaterfallConfig(config);
  if (seniorPaid < 0n || seniorPaid > config.seniorCap) {
    throw new Error("seniorPaid must be between 0 and seniorCap");
  }
  if (available <= config.protocolFee) {
    throw new Error(
      `Available amount (${available}) must exceed protocolFee (${config.protocolFee})`,
    );
  }

  const netDistributable = available - config.protocolFee;
  const seniorRemaining = config.seniorCap - seniorPaid;
  const seniorFill =
    netDistributable <= seniorRemaining ? netDistributable : seniorRemaining;
  const bucket2Pool =
    netDistributable <= seniorRemaining ? 0n : netDistributable - seniorRemaining;
  const newSeniorPaid = seniorPaid + seniorFill;

  let dustAssignedToFirst = 0n;
  const juniorPayouts: JuniorPayout[] = [];

  if (bucket2Pool > 0n) {
    const rawShares = config.juniorSplits.map(
      (s) => (bucket2Pool * BigInt(s.bps)) / TOTAL_BPS,
    );
    const sumShares = rawShares.reduce((acc, v) => acc + v, 0n);
    dustAssignedToFirst = bucket2Pool - sumShares;

    config.juniorSplits.forEach((s, idx) => {
      const amount = rawShares[idx]! + (idx === 0 ? dustAssignedToFirst : 0n);
      juniorPayouts.push({
        recipient: s.recipient,
        bps: s.bps,
        amount,
      });
    });
  }

  return {
    available,
    protocolFee: config.protocolFee,
    netDistributable,
    seniorFill,
    newSeniorPaid,
    bucket2Pool,
    juniorPayouts,
    dustAssignedToFirst,
    requiresContinuingOutput: newSeniorPaid < config.seniorCap,
  };
}

/** Aggregate payouts by recipient address so identical addresses get a single output. */
export function aggregatePayoutsByAddress(
  seniorRecipient: string,
  seniorFill: bigint,
  juniorPayouts: JuniorPayout[],
): Array<{ address: string; amount: bigint }> {
  const map = new Map<string, bigint>();
  if (seniorFill > 0n) {
    map.set(seniorRecipient, (map.get(seniorRecipient) ?? 0n) + seniorFill);
  }
  for (const jp of juniorPayouts) {
    if (jp.amount > 0n) {
      map.set(jp.recipient, (map.get(jp.recipient) ?? 0n) + jp.amount);
    }
  }
  return Array.from(map.entries()).map(([address, amount]) => ({
    address,
    amount,
  }));
}
