import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
import { deserializeDatum, serializeAddressObj } from "@meshsdk/core";

import {
  fetchSpillwayUtxos,
  SpillwayContract,
  type AssetClass,
  type CredentialSpec,
  type EscrowDatum,
  type EscrowState,
  type JuniorSplit,
  type WaterfallConfig,
  type WaterfallDatum,
} from "../src/index.js";
import {
  createProvider,
  createWalletFromEnv,
  loadEnv,
  resolveProviderConfig,
  waitForTx,
} from "../src/node.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const deploymentsPath = resolve(repoRoot, "deployments", "preprod.json");

for (const p of [
  resolve(repoRoot, ".env"),
  resolve(here, "..", ".env.local"),
  resolve(here, "..", ".env"),
]) {
  if (existsSync(p)) loadDotenv({ path: p, override: false });
}

type PlutusJson = {
  constructor: number;
  fields: PlutusJson[];
  bytes: string;
  int: number | string;
  list: PlutusJson[];
};

function parseCredential(c: PlutusJson): CredentialSpec {
  return {
    type: c.constructor === 0 ? "key" : "script",
    hash: c.fields[0]!.bytes,
  };
}

function parseAddress(addrObj: PlutusJson, networkId: 0 | 1): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return serializeAddressObj(addrObj as any, networkId);
}

function parseWaterfallConfig(cfg: PlutusJson, networkId: 0 | 1): WaterfallConfig {
  const asset: AssetClass = {
    policyId: cfg.fields[2]!.fields[0]!.bytes,
    assetNameHex: cfg.fields[2]!.fields[1]!.bytes,
  };
  const juniorSplits: JuniorSplit[] = cfg.fields[5]!.list.map((item) => ({
    recipient: parseAddress(item.fields[0]!, networkId),
    bps: Number(item.fields[1]!.int),
  }));
  return {
    vaultId: cfg.fields[0]!.bytes,
    admin: parseCredential(cfg.fields[1]!),
    asset,
    seniorRecipient: parseAddress(cfg.fields[3]!, networkId),
    seniorCap: BigInt(cfg.fields[4]!.int),
    juniorSplits,
    protocolFee: BigInt(cfg.fields[6]!.int),
    treasuryAddress: parseAddress(cfg.fields[7]!, networkId),
  };
}

function decodeWaterfallDatum(cborHex: string, networkId: 0 | 1): WaterfallDatum {
  const d = deserializeDatum(cborHex) as PlutusJson;
  return {
    config: parseWaterfallConfig(d.fields[0]!, networkId),
    seniorPaid: BigInt(d.fields[1]!.int),
  };
}

function decodeEscrowDatum(cborHex: string, networkId: 0 | 1): EscrowDatum {
  const d = deserializeDatum(cborHex) as PlutusJson;
  const st = d.fields[9]!;
  let state: EscrowState;
  if (st.constructor === 0) {
    state = { tag: "Funded" };
  } else if (st.constructor === 1) {
    state = {
      tag: "Submitted",
      proofHash: st.fields[0]!.bytes,
      disputeDeadline: BigInt(st.fields[1]!.int),
    };
  } else {
    state = { tag: "Disputed" };
  }

  return {
    escrowId: d.fields[0]!.bytes,
    client: parseCredential(d.fields[1]!),
    clientAddress: parseAddress(d.fields[2]!, networkId),
    agency: parseCredential(d.fields[3]!),
    arbiter: parseCredential(d.fields[4]!),
    asset: {
      policyId: d.fields[5]!.fields[0]!.bytes,
      assetNameHex: d.fields[5]!.fields[1]!.bytes,
    },
    amount: BigInt(d.fields[6]!.int),
    disputeWindowMs: BigInt(d.fields[7]!.int),
    waterfall: parseWaterfallConfig(d.fields[8]!, networkId),
    state,
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const deployment = JSON.parse(readFileSync(deploymentsPath, "utf8")) as {
    networkId: 0 | 1;
    addresses: {
      waterfallAddress: string;
      milestoneEscrowAddress: string;
    };
  };

  const { network, networkId, provider: providerCfg } = resolveProviderConfig(
    process.env,
  );
  const provider = createProvider(providerCfg);
  const nowMs = Date.now();

  console.log(
    `[Spillway Keeper] Network=${network} · Provider=${providerCfg.kind} · Time=${new Date(nowMs).toISOString()}`,
  );

  const [waterfallUtxos, escrowUtxos] = await Promise.all([
    fetchSpillwayUtxos(provider, deployment.addresses.waterfallAddress),
    fetchSpillwayUtxos(provider, deployment.addresses.milestoneEscrowAddress),
  ]);

  console.log(
    `[Spillway Keeper] Found ${waterfallUtxos.length} WaterfallSplit UTxO(s), ${escrowUtxos.length} MilestoneEscrow UTxO(s)`,
  );

  const eligibleEscrows: Array<{ utxo: (typeof escrowUtxos)[number]; datum: EscrowDatum }> = [];
  for (const utxo of escrowUtxos) {
    if (!utxo.output.plutusData) continue;
    try {
      const datum = decodeEscrowDatum(utxo.output.plutusData, networkId);
      if (
        datum.state.tag === "Submitted" &&
        BigInt(nowMs) > datum.state.disputeDeadline
      ) {
        eligibleEscrows.push({ utxo, datum });
      }
    } catch {
      // Skip non-matching datum
    }
  }

  const eligibleWaterfalls: Array<{
    utxo: (typeof waterfallUtxos)[number];
    datum: WaterfallDatum;
  }> = [];
  for (const utxo of waterfallUtxos) {
    if (!utxo.output.plutusData) continue;
    try {
      const datum = decodeWaterfallDatum(utxo.output.plutusData, networkId);
      const lovelace = BigInt(
        utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0",
      );
      // Require more than protocolFee + 5 ADA so continuing-only dust UTxOs are skipped
      if (lovelace > datum.config.protocolFee + 5_000_000n) {
        eligibleWaterfalls.push({ utxo, datum });
      }
    } catch {
      // Skip non-matching datum
    }
  }

  console.log(
    `[Spillway Keeper] Eligible for execution: ${eligibleEscrows.length} auto-release milestone(s), ${eligibleWaterfalls.length} waterfall vault(s).`,
  );

  if (dryRun || (eligibleEscrows.length === 0 && eligibleWaterfalls.length === 0)) {
    return;
  }

  const envRes = loadEnv([
    resolve(repoRoot, ".env"),
    resolve(here, "..", ".env.local"),
    resolve(here, "..", ".env"),
  ]);
  if (!envRes.ok) {
    console.log(
      `[Spillway Keeper] Read-only mode (missing ${envRes.missing.join(", ")}). Set WALLET_MNEMONIC to enable automatic submission.`,
    );
    return;
  }

  const { wallet } = await createWalletFromEnv(envRes.env);
  const contract = new SpillwayContract({
    provider,
    network: envRes.env.network === "mainnet" ? "mainnet" : "preprod",
    wallet,
    networkId: envRes.env.networkId,
  });

  for (const { utxo, datum } of eligibleEscrows) {
    console.log(
      `[Spillway Keeper] Submitting autoReleaseMilestone for ${utxo.input.txHash}#${utxo.input.outputIndex}...`,
    );
    const { tx } = await contract.autoReleaseMilestone({
      escrowUtxo: utxo,
      datum,
      nowMs,
    });
    await tx.sign();
    await tx.submit();
    console.log(
      `  Submitted: https://preprod.cardanoscan.io/transaction/${tx.txHash}`,
    );
    await waitForTx(provider, tx.txHash, datum.waterfall.treasuryAddress, 180_000);
    console.log(`  Confirmed autoReleaseMilestone!`);
  }

  for (const { utxo, datum } of eligibleWaterfalls) {
    console.log(
      `[Spillway Keeper] Submitting distributeWaterfall for ${utxo.input.txHash}#${utxo.input.outputIndex}...`,
    );
    const { tx } = await contract.distributeWaterfall({
      vaultUtxo: utxo,
      datum,
    });
    await tx.sign();
    await tx.submit();
    console.log(
      `  Submitted: https://preprod.cardanoscan.io/transaction/${tx.txHash}`,
    );
    await waitForTx(provider, tx.txHash, datum.config.treasuryAddress, 180_000);
    console.log(`  Confirmed distributeWaterfall!`);
  }
}

main().catch((err) => {
  console.error("[Spillway Keeper] Error:", err);
  process.exit(1);
});
