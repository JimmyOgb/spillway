import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, output, type BuiltTx } from "@meshsdk/core";

import {
  ADA_ASSET,
  aggregateVerifiedSettlementScore,
  credentialFromAddress,
  fetchSpillwayUtxos,
  SpillwayContract,
  type EscrowDatum,
  type WaterfallConfig,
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

const cardanoscanTx = (txHash: string) =>
  `https://preprod.cardanoscan.io/transaction/${txHash}`;

async function signSubmitAndWait(
  provider: ReturnType<typeof createProvider>,
  built: BuiltTx,
  waitAddress: string,
  label: string,
): Promise<string> {
  await built.sign();
  await built.submit();
  const txHash = built.txHash;
  console.log(`Submitted [${label}]: ${txHash}`);
  console.log(`  Explorer: ${cardanoscanTx(txHash)}`);
  await waitForTx(provider, txHash, waitAddress, 240_000);
  console.log(`Confirmed [${label}]`);
  return txHash;
}

async function deriveRoleAddress(words: string[], accountIndex: number): Promise<string> {
  const w = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words, accountIndex },
  });
  await w.init();
  return w.getChangeAddress();
}

async function main() {
  const envRes = loadEnv([
    resolve(repoRoot, ".env"),
    resolve(here, "..", ".env.local"),
    resolve(here, "..", ".env"),
  ]);
  if (!envRes.ok) {
    throw new Error(`Missing env vars: ${envRes.missing.join(", ")}`);
  }
  const env = envRes.env;
  if (env.network !== "preprod") {
    throw new Error(`Expected CARDANO_NETWORK=preprod, got ${env.network}`);
  }

  const { provider: providerCfg } = resolveProviderConfig(process.env);
  console.log(`Deploying Spillway to Cardano Preprod via ${providerCfg.kind}...`);

  const { wallet, provider } = await createWalletFromEnv(env);
  const deployerAddress = await wallet.getChangeAddress();
  console.log(`Deployer: ${deployerAddress}`);
  console.log("Waiting for funded UTxO(s) on Preprod...");

  let utxos = await provider.fetchAddressUTxOs(deployerAddress);
  let totalLovelace = 0n;
  const fundDeadline = Date.now() + 240_000;
  while (Date.now() < fundDeadline) {
    try {
      utxos = await provider.fetchAddressUTxOs(deployerAddress);
      totalLovelace = utxos.reduce((sum, u) => {
        const l = u.output.amount.find((a) => a.unit === "lovelace");
        return sum + BigInt(l?.quantity ?? "0");
      }, 0n);
      if (totalLovelace >= 200_000_000n) break;
    } catch {
      // Koios may still be syncing
    }
    await new Promise((r) => setTimeout(r, 5_000));
  }

  console.log(`Balance:  ${Number(totalLovelace) / 1_000_000} tADA (${utxos.length} UTxOs)`);
  if (totalLovelace < 200_000_000n) {
    throw new Error("Deployer needs at least 200 tADA on Preprod to seed all flows.");
  }

  // Ensure at least 2 UTxOs so Plutus transactions always have a dedicated collateral UTxO.
  if (utxos.length < 2) {
    console.log("Splitting a 15 tADA collateral UTxO for Plutus transactions...");
    const { TxBuilder } = await import("@meshsdk/core");
    const splitBuilder = new TxBuilder({ network: "preprod", provider });
    const splitBuilt = await splitBuilder.build(
      [output({ address: deployerAddress, value: { lovelace: 15_000_000n } })],
      { payer: wallet },
    );
    await signSubmitAndWait(provider, splitBuilt, deployerAddress, "splitCollateral");
  }

  const contract = new SpillwayContract({
    provider,
    network: "preprod",
    wallet,
    networkId: 0,
  });
  const addresses = contract.getAddresses();

  // Derive deterministic demo role addresses from the deployer mnemonic
  const seniorAddr = await deriveRoleAddress(env.mnemonic, 1);
  const junior1Addr = await deriveRoleAddress(env.mnemonic, 2);
  const junior2Addr = await deriveRoleAddress(env.mnemonic, 3);
  const junior3Addr = await deriveRoleAddress(env.mnemonic, 4);
  const treasuryAddr = await deriveRoleAddress(env.mnemonic, 5);

  const txHashes: Record<string, string> = {};

  // 1. Register waterfall_split withdraw-0 script credential (if not already registered)
  try {
    const regTx = await contract.registerWaterfallWithdrawScript();
    txHashes.registerWaterfallWithdraw = await signSubmitAndWait(
      provider,
      regTx,
      deployerAddress,
      "registerWaterfallWithdrawScript",
    );
  } catch (err) {
    console.log(
      "Note: registerWaterfallWithdrawScript skipped or already registered:",
      err instanceof Error ? err.message : String(err),
    );
  }

  // 2. Bucket B — Multi-Owner SPO Epoch Waterfall (create + distribute + open vault)
  const spoConfig: WaterfallConfig = {
    vaultId: "spo-epoch-preprod-01",
    admin: credentialFromAddress(deployerAddress),
    asset: ADA_ASSET,
    seniorRecipient: seniorAddr,
    seniorCap: 20_000_000n,
    juniorSplits: [
      { recipient: junior1Addr, bps: 5_000 },
      { recipient: junior2Addr, bps: 3_000 },
      { recipient: junior3Addr, bps: 2_000 },
    ],
    protocolFee: 3_000_000n,
    treasuryAddress: treasuryAddr,
  };

  const createSpoBuilt = await contract.createWaterfallVault({
    config: spoConfig,
    amount: 50_000_000n,
  });
  txHashes.spoCreateVault = await signSubmitAndWait(
    provider,
    createSpoBuilt,
    deployerAddress,
    "spoCreateVault",
  );

  const spoVaultUtxo = (await provider.fetchUTxOs(txHashes.spoCreateVault)).find(
    (u) => u.output.address === addresses.waterfallAddress,
  );
  if (!spoVaultUtxo) throw new Error("SPO vault UTxO not found after confirmation");

  const { tx: distSpoBuilt } = await contract.distributeWaterfall({
    vaultUtxo: spoVaultUtxo,
    datum: { config: spoConfig, seniorPaid: 0n },
  });
  txHashes.spoDistributeWaterfall = await signSubmitAndWait(
    provider,
    distSpoBuilt,
    deployerAddress,
    "spoDistributeWaterfall",
  );

  // Seed one active open SPO waterfall vault UTxO for judge inspection
  const openSpoBuilt = await contract.createWaterfallVault({
    config: { ...spoConfig, vaultId: "spo-epoch-preprod-open" },
    amount: 40_000_000n,
  });
  txHashes.spoOpenVault = await signSubmitAndWait(
    provider,
    openSpoBuilt,
    deployerAddress,
    "spoOpenVault",
  );

  // 3. Bucket A — Agency Milestone Escrow -> Submit -> Approve -> Atomic Waterfall
  const escrowDatum: Omit<EscrowDatum, "state"> = {
    escrowId: "agency-milestone-preprod-01",
    client: credentialFromAddress(deployerAddress),
    clientAddress: deployerAddress,
    agency: credentialFromAddress(deployerAddress),
    arbiter: credentialFromAddress(deployerAddress),
    asset: ADA_ASSET,
    amount: 60_000_000n,
    disputeWindowMs: 60_000n,
    waterfall: {
      vaultId: "agency-wf-preprod-01",
      admin: credentialFromAddress(deployerAddress),
      asset: ADA_ASSET,
      seniorRecipient: seniorAddr,
      seniorCap: 15_000_000n,
      juniorSplits: [
        { recipient: junior1Addr, bps: 5_000 },
        { recipient: junior2Addr, bps: 3_000 },
        { recipient: junior3Addr, bps: 2_000 },
      ],
      protocolFee: 3_000_000n,
      treasuryAddress: treasuryAddr,
    },
  };

  txHashes.escrowFund = await signSubmitAndWait(
    provider,
    await contract.fundMilestone(escrowDatum),
    deployerAddress,
    "escrowFund",
  );

  const fundedUtxo = (await provider.fetchUTxOs(txHashes.escrowFund)).find(
    (u) => u.output.address === addresses.milestoneEscrowAddress,
  );
  if (!fundedUtxo) throw new Error("Funded escrow UTxO not found");

  const { tx: submitBuilt, nextDatum } = await contract.submitDeliverable({
    escrowUtxo: fundedUtxo,
    datum: { ...escrowDatum, state: { tag: "Funded" } },
    proofHash: "ipfs://bafybeigspillwaypreprodproof01",
    nowMs: Date.now(),
  });
  txHashes.escrowSubmit = await signSubmitAndWait(
    provider,
    submitBuilt,
    deployerAddress,
    "escrowSubmit",
  );

  const submittedUtxo = (await provider.fetchUTxOs(txHashes.escrowSubmit)).find(
    (u) => u.output.address === addresses.milestoneEscrowAddress,
  );
  if (!submittedUtxo) throw new Error("Submitted escrow UTxO not found");

  const { tx: approveBuilt } = await contract.approveMilestone({
    escrowUtxo: submittedUtxo,
    datum: nextDatum,
  });
  txHashes.escrowApprove = await signSubmitAndWait(
    provider,
    approveBuilt,
    deployerAddress,
    "escrowApprove",
  );

  // Seed one active open MilestoneEscrow UTxO for judge inspection
  txHashes.escrowOpen = await signSubmitAndWait(
    provider,
    await contract.fundMilestone({
      ...escrowDatum,
      escrowId: "agency-milestone-preprod-open",
      amount: 35_000_000n,
    }),
    deployerAddress,
    "escrowOpen",
  );

  // 4. Linear Vesting (contracts_library/vesting/linear)
  const now = Date.now();
  const vestingBuilt = await contract.createLinearVesting({
    beneficiary: credentialFromAddress(deployerAddress),
    locker: credentialFromAddress(deployerAddress),
    asset: ADA_ASSET,
    total: 20_000_000n,
    startTimeMs: now,
    endTimeMs: now + 3_600_000,
    recoveryTimeMs: now + 7_200_000,
  });
  txHashes.linearVestingCreate = await signSubmitAndWait(
    provider,
    vestingBuilt,
    deployerAddress,
    "linearVestingCreate",
  );

  // Verify live UTxO queries & Verified Settlement Score
  const [liveWaterfallUtxos, liveEscrowUtxos, liveVestingUtxos] =
    await Promise.all([
      fetchSpillwayUtxos(provider, addresses.waterfallAddress),
      fetchSpillwayUtxos(provider, addresses.milestoneEscrowAddress),
      fetchSpillwayUtxos(provider, addresses.linearVestingAddress),
    ]);

  const agencyCred = credentialFromAddress(deployerAddress);
  const settlementScore = aggregateVerifiedSettlementScore(agencyCred.hash, [
    {
      agencyHash: agencyCred.hash,
      txHash: txHashes.escrowApprove,
      settledLovelace: escrowDatum.amount,
      wasDisputed: false,
    },
  ]);

  const deployment = {
    network: "preprod",
    networkId: 0,
    deployedAt: new Date().toISOString(),
    deployerAddress,
    roleAddresses: {
      seniorRecipient: seniorAddr,
      junior1: junior1Addr,
      junior2: junior2Addr,
      junior3: junior3Addr,
      treasury: treasuryAddr,
    },
    addresses,
    transactions: Object.fromEntries(
      Object.entries(txHashes).map(([k, txHash]) => [
        k,
        { txHash, explorerUrl: cardanoscanTx(txHash) },
      ]),
    ),
    liveUtxoCounts: {
      waterfallSplit: liveWaterfallUtxos.length,
      milestoneEscrow: liveEscrowUtxos.length,
      linearVesting: liveVestingUtxos.length,
    },
    verifiedSettlementScore: {
      ...settlementScore,
      totalSettledLovelace: settlementScore.totalSettledLovelace.toString(),
    },
  };

  mkdirSync(dirname(deploymentsPath), { recursive: true });
  writeFileSync(deploymentsPath, `${JSON.stringify(deployment, null, 2)}\n`, "utf-8");

  console.log("\n=== Preprod Deployment Complete ===");
  console.log(`Saved: ${deploymentsPath}`);
  console.log("Live UTxO counts:", deployment.liveUtxoCounts);
  console.log("Verified Settlement Score:", deployment.verifiedSettlementScore);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
