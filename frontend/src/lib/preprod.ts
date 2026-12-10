import preprodJson from "../../../deployments/preprod.json";

export type PreprodDeployment = typeof preprodJson;
export const PREPROD_DEPLOYMENT: PreprodDeployment = preprodJson;

export type JuniorSplitPreset = {
  id: string;
  label: string;
  bps: number;
};

export type WaterfallPreset = {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  assetSymbol: string;
  defaultDeposit: number;
  maxDeposit: number;
  seniorLabel: string;
  seniorCap: number;
  protocolFee: number;
  disputeWindowLabel?: string;
  juniorSplits: JuniorSplitPreset[];
};

export const SPILLWAY_PRESETS: WaterfallPreset[] = [
  {
    id: "spo-epoch",
    title: "Multi-Owner SPO Epoch Spillway",
    subtitle:
      "Bucket B Wedge: 5-day Ouroboros epoch rewards cover fixed bare-metal server ops first, then overflow across co-owners.",
    badge: "Bucket B · SPO Wedge",
    assetSymbol: "ADA",
    defaultDeposit: 2000,
    maxDeposit: 5000,
    seniorLabel: "Server & Relay Ops (Bucket 1)",
    seniorCap: 400,
    protocolFee: 3,
    juniorSplits: [
      { id: "co1", label: "Pool Operator (50%)", bps: 5000 },
      { id: "co2", label: "Infra Partner (30%)", bps: 3000 },
      { id: "co3", label: "Community Charity (20%)", bps: 2000 },
    ],
  },
  {
    id: "agency-escrow",
    title: "Remote Agency Milestone Escrow",
    subtitle:
      "Bucket A Scale: Client milestone auto-releases after the 60s demo dispute window, recouping project expenses before team split.",
    badge: "Bucket A · Milestone Escrow",
    assetSymbol: "USDCx",
    defaultDeposit: 4000,
    maxDeposit: 8000,
    seniorLabel: "Project Expense Recoupment (Bucket 1)",
    seniorCap: 1000,
    protocolFee: 5,
    disputeWindowLabel: "60s Demo Window (72h Prod)",
    juniorSplits: [
      { id: "lead", label: "Tech Lead (50%)", bps: 5000 },
      { id: "dev", label: "Smart Contract Dev (30%)", bps: 3000 },
      { id: "treasury", label: "Agency 2-of-3 Treasury (20%)", bps: 2000 },
    ],
  },
];

export type SimulatedBreakdown = {
  deposit: number;
  protocolFee: number;
  netDistributable: number;
  seniorFill: number;
  seniorProgressPct: number;
  bucket2Pool: number;
  dustAssignedToFirst: number;
  requiresContinuingOutput: boolean;
  juniorPayouts: Array<{
    id: string;
    label: string;
    bps: number;
    amount: number;
  }>;
};

/**
 * Exact integer-unit mirror of `on-chain/lib/spillway/waterfall_logic.ak`
 * (using 1e-6 micro-units for deterministic rounding & dust to index 0).
 */
export function simulateWaterfall(
  preset: WaterfallPreset,
  depositAmount: number,
  seniorAlreadyPaid = 0,
): SimulatedBreakdown {
  const SCALE = 1_000_000n;
  const available = BigInt(Math.max(0, Math.round(depositAmount))) * SCALE;
  const fee = BigInt(preset.protocolFee) * SCALE;
  const cap = BigInt(preset.seniorCap) * SCALE;
  const paid = BigInt(seniorAlreadyPaid) * SCALE;

  if (available <= fee) {
    return {
      deposit: depositAmount,
      protocolFee: preset.protocolFee,
      netDistributable: 0,
      seniorFill: 0,
      seniorProgressPct: 0,
      bucket2Pool: 0,
      dustAssignedToFirst: 0,
      requiresContinuingOutput: paid < cap,
      juniorPayouts: preset.juniorSplits.map((s) => ({ ...s, amount: 0 })),
    };
  }

  const net = available - fee;
  const seniorRemaining = cap > paid ? cap - paid : 0n;
  const seniorFill = net <= seniorRemaining ? net : seniorRemaining;
  const bucket2Pool = net <= seniorRemaining ? 0n : net - seniorRemaining;
  const newSeniorPaid = paid + seniorFill;

  let dust = 0n;
  const juniorPayouts = preset.juniorSplits.map((s) => ({
    ...s,
    amount: 0,
  }));

  if (bucket2Pool > 0n) {
    const raw = preset.juniorSplits.map(
      (s) => (bucket2Pool * BigInt(s.bps)) / 10_000n,
    );
    const sum = raw.reduce((a, b) => a + b, 0n);
    dust = bucket2Pool - sum;
    preset.juniorSplits.forEach((s, i) => {
      const micro = raw[i]! + (i === 0 ? dust : 0n);
      juniorPayouts[i] = {
        ...s,
        amount: Number(micro) / 1_000_000,
      };
    });
  }

  const seniorProgressPct =
    cap === 0n ? 100 : Math.min(100, Number((newSeniorPaid * 100n) / cap));

  return {
    deposit: depositAmount,
    protocolFee: preset.protocolFee,
    netDistributable: Number(net) / 1_000_000,
    seniorFill: Number(seniorFill) / 1_000_000,
    seniorProgressPct,
    bucket2Pool: Number(bucket2Pool) / 1_000_000,
    dustAssignedToFirst: Number(dust),
    requiresContinuingOutput: newSeniorPaid < cap,
    juniorPayouts,
  };
}
