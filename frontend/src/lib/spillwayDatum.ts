export type AssetClass = {
  policyId: string;
  assetNameHex: string;
};

export const ADA_ASSET: AssetClass = { policyId: "", assetNameHex: "" };

/**
 * Preprod test stablecoin asset (6 decimals, matching tADA micro-units)
 * to demonstrate Spillway's native AssetClass validator support.
 */
export const PREPROD_USDCX_ASSET: AssetClass = {
  policyId: "16a55b2a349361ff88c03788f93e1e966e5d689605d044fef722ddde",
  assetNameHex: "5553444378", // "USDCx"
};

export type AssetOption = "tADA" | "USDCx";

export function assetOptionToClass(option: AssetOption): AssetClass {
  return option === "USDCx" ? PREPROD_USDCX_ASSET : ADA_ASSET;
}

export type CredentialSpec =
  | { type: "key"; hash: string }
  | { type: "script"; hash: string };

export type JuniorSplit = {
  recipient: string;
  bps: number;
};

export type WaterfallConfig = {
  vaultId: string;
  admin: CredentialSpec;
  asset: AssetClass;
  seniorRecipient: string;
  seniorCap: bigint;
  juniorSplits: JuniorSplit[];
  protocolFee: bigint;
  treasuryAddress: string;
};

export type WaterfallDatum = {
  config: WaterfallConfig;
  seniorPaid: bigint;
};

export type EscrowState =
  | { tag: "Funded" }
  | { tag: "Submitted"; proofHash: string; disputeDeadline: bigint }
  | { tag: "Disputed" };

export type EscrowDatum = {
  escrowId: string;
  client: CredentialSpec;
  clientAddress: string;
  agency: CredentialSpec;
  arbiter: CredentialSpec;
  asset: AssetClass;
  amount: bigint;
  disputeWindowMs: bigint;
  waterfall: WaterfallConfig;
  state: EscrowState;
};

export type DecodedWaterfallSummary = {
  kind: "waterfall";
  vaultId: string;
  seniorRecipient: string;
  seniorCapLovelace: string;
  seniorPaidLovelace: string;
  protocolFeeLovelace: string;
  treasuryAddress: string;
  assetSymbol: AssetOption;
  juniorSplits: Array<{ recipient: string; bps: number }>;
};

export type DecodedEscrowSummary = {
  kind: "escrow";
  escrowId: string;
  clientAddress: string;
  amountLovelace: string;
  disputeWindowMs: string;
  stateTag: "Funded" | "Submitted" | "Disputed";
  disputeDeadlineMs?: string;
  proofHash?: string;
  isAutoReleaseEligible: boolean;
  assetSymbol: AssetOption;
  waterfall: {
    vaultId: string;
    seniorRecipient: string;
    seniorCapLovelace: string;
    protocolFeeLovelace: string;
    treasuryAddress: string;
    juniorSplits: Array<{ recipient: string; bps: number }>;
  };
};

export type SettlementBreakdown = {
  available: bigint;
  protocolFee: bigint;
  netDistributable: bigint;
  seniorFill: bigint;
  newSeniorPaid: bigint;
  bucket2Pool: bigint;
  juniorPayouts: Array<{ recipient: string; bps: number; amount: bigint }>;
  dustAssignedToFirst: bigint;
  requiresContinuingOutput: boolean;
};

export const TOTAL_BPS = 10_000n;

export function hexToUtf8Safe(hex: string): string {
  if (!hex || hex.length % 2 !== 0) return hex;
  try {
    const bytes = new Uint8Array(
      hex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)),
    );
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return /^[\x20-\x7E]+$/.test(decoded) ? decoded : hex;
  } catch {
    return hex;
  }
}

export function computeWaterfallBreakdown(
  config: WaterfallConfig,
  seniorPaid: bigint,
  available: bigint,
): SettlementBreakdown {
  if (available <= config.protocolFee) {
    throw new Error(
      `Available amount (${available}) must exceed protocolFee (${config.protocolFee})`,
    );
  }
  const netDistributable = available - config.protocolFee;
  const seniorRemaining =
    config.seniorCap > seniorPaid ? config.seniorCap - seniorPaid : 0n;
  const seniorFill =
    netDistributable <= seniorRemaining ? netDistributable : seniorRemaining;
  const bucket2Pool =
    netDistributable <= seniorRemaining ? 0n : netDistributable - seniorRemaining;
  const newSeniorPaid = seniorPaid + seniorFill;

  let dustAssignedToFirst = 0n;
  const juniorPayouts: Array<{ recipient: string; bps: number; amount: bigint }> =
    [];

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

export function aggregatePayoutsByAddress(
  seniorRecipient: string,
  seniorFill: bigint,
  juniorPayouts: Array<{ recipient: string; amount: bigint }>,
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
