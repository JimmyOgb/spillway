import { NextResponse } from "next/server";

import { PREPROD_DEPLOYMENT } from "@/lib/preprod";

export const dynamic = "force-dynamic";

type LiveUtxo = {
  txHash: string;
  outputIndex: number;
  lovelace: string;
  hasInlineDatum: boolean;
};

type ScriptLiveState = {
  address: string;
  scriptHash: string;
  utxoCount: number;
  lockedLovelace: string;
  utxos: LiveUtxo[];
};

async function fetchBatchViaKoios(
  addresses: string[],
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
    body: JSON.stringify({ _addresses: addresses }),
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
      inline_datum?: unknown;
    }>;
  }>;
  const map = new Map<string, { utxos: LiveUtxo[]; lockedLovelace: string }>();
  for (const entry of data) {
    const utxos: LiveUtxo[] = (entry.utxo_set ?? []).map((u) => ({
      txHash: u.tx_hash,
      outputIndex: u.tx_index,
      lovelace: u.value,
      hasInlineDatum: Boolean(u.inline_datum),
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
          addresses.waterfallAddress,
          addresses.milestoneEscrowAddress,
          addresses.linearVestingAddress,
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
