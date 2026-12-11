import { NextResponse } from "next/server";

import { PREPROD_DEPLOYMENT } from "@/lib/preprod";
import { hexToUtf8Safe } from "@/lib/spillwayDatum";

export const dynamic = "force-dynamic";

type PlutusJsonNode = {
  constructor?: number;
  fields?: PlutusJsonNode[];
  bytes?: string;
  int?: number | string;
  list?: PlutusJsonNode[];
};

export type DecodedUtxoSummary =
  | {
      kind: "waterfall";
      vaultId: string;
      seniorCapLovelace: string;
      seniorPaidLovelace: string;
      protocolFeeLovelace: string;
      juniorCount: number;
      assetSymbol: "tADA" | "USDCx";
    }
  | {
      kind: "escrow";
      escrowId: string;
      amountLovelace: string;
      disputeWindowMs: string;
      stateTag: "Funded" | "Submitted" | "Disputed";
      disputeDeadlineMs?: string;
      isAutoReleaseEligible: boolean;
      protocolFeeLovelace: string;
      seniorCapLovelace: string;
      assetSymbol: "tADA" | "USDCx";
    };

type LiveUtxo = {
  txHash: string;
  outputIndex: number;
  lovelace: string;
  hasInlineDatum: boolean;
  inlineDatumHex?: string;
  decoded?: DecodedUtxoSummary | null;
};

type ScriptLiveState = {
  address: string;
  scriptHash: string;
  utxoCount: number;
  lockedLovelace: string;
  utxos: LiveUtxo[];
};

function decodeKoiosPlutusSummary(
  kind: "waterfall" | "escrow",
  value: PlutusJsonNode | undefined,
  nowMs: number,
): DecodedUtxoSummary | null {
  if (!value || !Array.isArray(value.fields)) return null;
  try {
    if (kind === "waterfall") {
      const cfg = value.fields[0];
      if (!cfg?.fields || cfg.fields.length < 8) return null;
      const vaultId = hexToUtf8Safe(cfg.fields[0]?.bytes ?? "");
      const policyId = cfg.fields[2]?.fields?.[0]?.bytes ?? "";
      const seniorCapLovelace = String(cfg.fields[4]?.int ?? "0");
      const juniorCount = cfg.fields[5]?.list?.length ?? 0;
      const protocolFeeLovelace = String(cfg.fields[6]?.int ?? "0");
      const seniorPaidLovelace = String(value.fields[1]?.int ?? "0");
      return {
        kind: "waterfall",
        vaultId,
        seniorCapLovelace,
        seniorPaidLovelace,
        protocolFeeLovelace,
        juniorCount,
        assetSymbol: policyId ? "USDCx" : "tADA",
      };
    }

    if (value.fields.length < 10) return null;
    const escrowId = hexToUtf8Safe(value.fields[0]?.bytes ?? "");
    const policyId = value.fields[5]?.fields?.[0]?.bytes ?? "";
    const amountLovelace = String(value.fields[6]?.int ?? "0");
    const disputeWindowMs = String(value.fields[7]?.int ?? "0");
    const wf = value.fields[8];
    const seniorCapLovelace = String(wf?.fields?.[4]?.int ?? "0");
    const protocolFeeLovelace = String(wf?.fields?.[6]?.int ?? "0");
    const st = value.fields[9];
    const ctor = st?.constructor ?? 0;
    const stateTag: "Funded" | "Submitted" | "Disputed" =
      ctor === 1 ? "Submitted" : ctor === 2 ? "Disputed" : "Funded";
    const disputeDeadlineMs =
      stateTag === "Submitted" ? String(st?.fields?.[1]?.int ?? "0") : undefined;
    const isAutoReleaseEligible =
      stateTag === "Submitted" &&
      disputeDeadlineMs !== undefined &&
      nowMs > Number(disputeDeadlineMs);

    return {
      kind: "escrow",
      escrowId,
      amountLovelace,
      disputeWindowMs,
      stateTag,
      disputeDeadlineMs,
      isAutoReleaseEligible,
      protocolFeeLovelace,
      seniorCapLovelace,
      assetSymbol: policyId ? "USDCx" : "tADA",
    };
  } catch {
    return null;
  }
}

async function fetchBatchViaKoios(
  addresses: Array<{ address: string; kind: "waterfall" | "escrow" | "vesting" }>,
  koiosToken?: string,
): Promise<Map<string, { utxos: LiveUtxo[]; lockedLovelace: string }>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (koiosToken) {
    headers.Authorization = `Bearer ${koiosToken}`;
  }
  const res = await fetch("https://preprod.koios.rest/api/v1/address_info", {
    method: "POST",
    headers,
    body: JSON.stringify({ _addresses: addresses.map((a) => a.address) }),
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    throw new Error(`Koios HTTP ${res.status}`);
  }
  const data = (await res.json()) as Array<{
    address: string;
    balance?: string;
    utxo_set?: Array<{
      tx_hash: string;
      tx_index: number;
      value: string;
      inline_datum?: { bytes?: string; value?: PlutusJsonNode } | null;
    }>;
  }>;
  const nowMs = Date.now();
  const kindByAddr = new Map(addresses.map((a) => [a.address, a.kind]));
  const map = new Map<string, { utxos: LiveUtxo[]; lockedLovelace: string }>();
  for (const entry of data) {
    const kind = kindByAddr.get(entry.address) ?? "vesting";
    const utxos: LiveUtxo[] = (entry.utxo_set ?? []).map((u) => ({
      txHash: u.tx_hash,
      outputIndex: u.tx_index,
      lovelace: u.value,
      hasInlineDatum: Boolean(u.inline_datum),
      inlineDatumHex: u.inline_datum?.bytes,
      decoded:
        kind === "waterfall" || kind === "escrow"
          ? decodeKoiosPlutusSummary(kind, u.inline_datum?.value, nowMs)
          : null,
    }));
    map.set(entry.address, {
      utxos,
      lockedLovelace: entry.balance ?? "0",
    });
  }
  return map;
}

async function fetchAddressStateViaBlockfrost(
  address: string,
  projectId: string,
): Promise<{ utxos: LiveUtxo[]; lockedLovelace: string }> {
  const baseUrl = projectId.startsWith("http")
    ? projectId
    : "https://cardano-preprod.blockfrost.io/api/v0";
  const headers: Record<string, string> = projectId.startsWith("http")
    ? {}
    : { project_id: projectId };

  const res = await fetch(`${baseUrl}/addresses/${address}/utxos`, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 404) {
    return { utxos: [], lockedLovelace: "0" };
  }
  if (!res.ok) {
    throw new Error(`Blockfrost HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<{
    tx_hash: string;
    output_index: number;
    amount: Array<{ unit: string; quantity: string }>;
    inline_datum?: string | null;
  }>;
  let total = 0n;
  const utxos: LiveUtxo[] = rows.map((r) => {
    const lovelace = r.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0";
    total += BigInt(lovelace);
    return {
      txHash: r.tx_hash,
      outputIndex: r.output_index,
      lovelace,
      hasInlineDatum: Boolean(r.inline_datum),
      inlineDatumHex: r.inline_datum ?? undefined,
    };
  });
  return { utxos, lockedLovelace: total.toString() };
}

export async function GET() {
  const bfKey = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
  const demeterKey = (process.env.DEMETER_API_KEY ?? "").trim();
  const koiosToken = (process.env.KOIOS_TOKEN ?? "").trim();

  const useBlockfrost = bfKey !== "" || demeterKey !== "";
  const providerLabel = useBlockfrost
    ? bfKey
      ? "Preprod · Blockfrost"
      : "Preprod · Demeter"
    : "Preprod · Koios";

  const bfArg =
    bfKey ||
    `https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`;

  try {
    const { addresses, verifiedSettlementScore, transactions, deployedAt } =
      PREPROD_DEPLOYMENT;

    let waterfallSplit: ScriptLiveState;
    let milestoneEscrow: ScriptLiveState;
    let linearVesting: ScriptLiveState;

    if (useBlockfrost) {
      const fetchOne = async (
        address: string,
        scriptHash: string,
      ): Promise<ScriptLiveState> => {
        const res = await fetchAddressStateViaBlockfrost(address, bfArg);
        return {
          address,
          scriptHash,
          utxoCount: res.utxos.length,
          lockedLovelace: res.lockedLovelace,
          utxos: res.utxos,
        };
      };
      [waterfallSplit, milestoneEscrow, linearVesting] = await Promise.all([
        fetchOne(addresses.waterfallAddress, addresses.waterfallScriptHash),
        fetchOne(
          addresses.milestoneEscrowAddress,
          addresses.milestoneEscrowScriptHash,
        ),
        fetchOne(
          addresses.linearVestingAddress,
          addresses.linearVestingScriptHash,
        ),
      ]);
    } else {
      const batch = await fetchBatchViaKoios(
        [
          { address: addresses.waterfallAddress, kind: "waterfall" },
          { address: addresses.milestoneEscrowAddress, kind: "escrow" },
          { address: addresses.linearVestingAddress, kind: "vesting" },
        ],
        koiosToken || undefined,
      );
      const fromBatch = (
        address: string,
        scriptHash: string,
      ): ScriptLiveState => {
        const res = batch.get(address) ?? { utxos: [], lockedLovelace: "0" };
        return {
          address,
          scriptHash,
          utxoCount: res.utxos.length,
          lockedLovelace: res.lockedLovelace,
          utxos: res.utxos,
        };
      };
      waterfallSplit = fromBatch(
        addresses.waterfallAddress,
        addresses.waterfallScriptHash,
      );
      milestoneEscrow = fromBatch(
        addresses.milestoneEscrowAddress,
        addresses.milestoneEscrowScriptHash,
      );
      linearVesting = fromBatch(
        addresses.linearVestingAddress,
        addresses.linearVestingScriptHash,
      );
    }

    const eligibleAutoReleaseCount = milestoneEscrow.utxos.filter(
      (u) => u.decoded?.kind === "escrow" && u.decoded.isAutoReleaseEligible,
    ).length;

    const readyWaterfallCount = waterfallSplit.utxos.filter(
      (u) =>
        u.decoded?.kind === "waterfall" &&
        BigInt(u.lovelace) > BigInt(u.decoded.protocolFeeLovelace),
    ).length;

    return NextResponse.json({
      ok: true,
      network: "preprod",
      provider: providerLabel,
      deployedAt,
      scripts: {
        waterfallSplit,
        milestoneEscrow,
        linearVesting,
      },
      keeperStatus: {
        eligibleAutoReleaseCount,
        readyWaterfallCount,
        checkedAt: new Date().toISOString(),
      },
      verifiedSettlementScore,
      transactions,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        network: "preprod",
        provider: providerLabel,
        error: err instanceof Error ? err.message : "Failed to query Preprod",
        verifiedSettlementScore: PREPROD_DEPLOYMENT.verifiedSettlementScore,
        transactions: PREPROD_DEPLOYMENT.transactions,
      },
      { status: 502 },
    );
  }
}
