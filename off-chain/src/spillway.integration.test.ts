import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { chainTime } from "./settings.js";
import {
  ADA_ASSET,
  credentialFromAddress,
} from "./spillway/codec.js";
import { hasBundledBlueprint, SpillwayContract } from "./spillway/contract.js";
import type { EscrowDatum, WaterfallConfig } from "./spillway/types.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function signAndSubmit(built: BuiltTx): Promise<string> {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for devnet state");
}

function brewWallet(provider: YaciProvider): MeshWallet {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  return new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
}

async function topupWithRetry(
  provider: YaciProvider,
  address: string,
  ada: string,
  tries = 5,
): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      await provider.addressTopup(address, ada);
      return;
    } catch (err) {
      if (i === tries - 1) throw err;
      await wait(2000);
    }
  }
}

async function lovelaceAt(provider: YaciProvider, address: string): Promise<bigint> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.reduce((sum, u) => {
    const lovelace = u.output.amount.find((a) => a.unit === "lovelace");
    return sum + BigInt(lovelace?.quantity ?? "0");
  }, 0n);
}

(canRun ? describe : describe.skip)(
  "Spillway end-to-end on Yaci DevKit",
  () => {
    it(
      "Bucket B: Multi-owner SPO Epoch Waterfall (partial Bucket 1 -> overflow into Bucket 2 + stake credential)",
      async () => {
        const provider = new YaciProvider(indexerUrl, adminUrl);
        const spoWallet = brewWallet(provider);
        const seniorWallet = brewWallet(provider);
        const junior1Wallet = brewWallet(provider);
        const junior2Wallet = brewWallet(provider);
        const junior3Wallet = brewWallet(provider);
        const treasuryWallet = brewWallet(provider);

        await Promise.all([
          spoWallet.init(),
          seniorWallet.init(),
          junior1Wallet.init(),
          junior2Wallet.init(),
          junior3Wallet.init(),
          treasuryWallet.init(),
        ]);

        const spoAddr = await spoWallet.getChangeAddress();
        await topupWithRetry(provider, spoAddr, "10");
        await topupWithRetry(provider, spoAddr, "5000");
        await poll(
          () => provider.fetchAddressUTxOs(spoAddr),
          (u) => u.length >= 2,
        );

        const network = await resolveNetwork(
          { network: "preprod", provider: { kind: "yaci", url: indexerUrl, adminUrl } },
          provider,
        );
        const contract = new SpillwayContract({
          provider,
          network,
          wallet: spoWallet,
          networkId: 0,
        });

        const seniorAddr = await seniorWallet.getChangeAddress();
        const junior1Addr = await junior1Wallet.getChangeAddress();
        const junior2Addr = await junior2Wallet.getChangeAddress();
        const junior3Addr = await junior3Wallet.getChangeAddress();
        const treasuryAddr = await treasuryWallet.getChangeAddress();

        const stakeHash = "cc".repeat(28);
        const config: WaterfallConfig = {
          vaultId: "spo-epoch-e2e",
          admin: credentialFromAddress(spoAddr),
          asset: ADA_ASSET,
          seniorRecipient: seniorAddr,
          seniorCap: 400_000_000n,
          juniorSplits: [
            { recipient: junior1Addr, bps: 5_000 },
            { recipient: junior2Addr, bps: 3_000 },
            { recipient: junior3Addr, bps: 2_000 },
          ],
          protocolFee: 3_000_000n,
          treasuryAddress: treasuryAddr,
        };

        // Tranche 1: Lock 200 ADA (< 400 ADA seniorCap) with stake credential
        const create1 = await contract.createWaterfallVault({
          config,
          amount: 200_000_000n,
          stakeCredentialHash: stakeHash,
        });
        const create1Tx = await signAndSubmit(create1);
        await waitForTx(provider, create1Tx, spoAddr, 45_000);

        const vaultAddr = contract.getAddresses(stakeHash).waterfallAddress;
        const vault1Utxo = (await provider.fetchUTxOs(create1Tx)).find(
          (u) => u.output.address === vaultAddr,
        )!;
        expect(vault1Utxo).toBeDefined();

        // Distribute Tranche 1 -> 197 ADA to senior, 3 ADA fee, continuing UTxO at vaultAddr
        const dist1 = await contract.distributeWaterfall({
          vaultUtxo: vault1Utxo,
          datum: { config, seniorPaid: 0n },
        });
        const dist1Tx = await signAndSubmit(dist1.tx);
        await waitForTx(provider, dist1Tx, spoAddr, 45_000);

        expect(await lovelaceAt(provider, seniorAddr)).toBe(197_000_000n);
        expect(await lovelaceAt(provider, treasuryAddr)).toBe(3_000_000n);

        // Tranche 2: Lock 500 ADA with seniorPaid = 197 ADA -> fills remaining 203 ADA + 294 ADA Bucket 2
        const create2 = await contract.createWaterfallVault({
          config,
          amount: 500_000_000n,
          seniorPaid: 197_000_000n,
          stakeCredentialHash: stakeHash,
        });
        const create2Tx = await signAndSubmit(create2);
        await waitForTx(provider, create2Tx, spoAddr, 45_000);

        const vault2Utxo = (await provider.fetchUTxOs(create2Tx)).find(
          (u) => u.output.address === vaultAddr,
        )!;
        const dist2 = await contract.distributeWaterfall({
          vaultUtxo: vault2Utxo,
          datum: { config, seniorPaid: 197_000_000n },
        });
        const dist2Tx = await signAndSubmit(dist2.tx);
        await waitForTx(provider, dist2Tx, spoAddr, 45_000);

        expect(await lovelaceAt(provider, seniorAddr)).toBe(400_000_000n);
        expect(await lovelaceAt(provider, treasuryAddr)).toBe(6_000_000n);
        expect(await lovelaceAt(provider, junior1Addr)).toBe(147_000_000n);
        expect(await lovelaceAt(provider, junior2Addr)).toBe(88_200_000n);
        expect(await lovelaceAt(provider, junior3Addr)).toBe(58_800_000n);
      },
      180_000,
    );

    it(
      "Bucket A: Agency Milestone Escrow -> Submit -> Approve -> Atomic Waterfall Split",
      async () => {
        const provider = new YaciProvider(indexerUrl, adminUrl);
        const clientWallet = brewWallet(provider);
        const agencyWallet = brewWallet(provider);
        const expenseWallet = brewWallet(provider);
        const leadWallet = brewWallet(provider);
        const devWallet = brewWallet(provider);
        const treasuryWallet = brewWallet(provider);

        await Promise.all([
          clientWallet.init(),
          agencyWallet.init(),
          expenseWallet.init(),
          leadWallet.init(),
          devWallet.init(),
          treasuryWallet.init(),
        ]);

        const clientAddr = await clientWallet.getChangeAddress();
        const agencyAddr = await agencyWallet.getChangeAddress();
        await topupWithRetry(provider, clientAddr, "5000");
        await topupWithRetry(provider, agencyAddr, "100");
        await Promise.all([
          poll(() => provider.fetchAddressUTxOs(clientAddr), (u) => u.length >= 1),
          poll(() => provider.fetchAddressUTxOs(agencyAddr), (u) => u.length >= 1),
        ]);

        const network = await resolveNetwork(
          { network: "preprod", provider: { kind: "yaci", url: indexerUrl, adminUrl } },
          provider,
        );
        const clientContract = new SpillwayContract({
          provider,
          network,
          wallet: clientWallet,
          networkId: 0,
        });
        const agencyContract = new SpillwayContract({
          provider,
          network,
          wallet: agencyWallet,
          networkId: 0,
        });

        const expenseAddr = await expenseWallet.getChangeAddress();
        const leadAddr = await leadWallet.getChangeAddress();
        const devAddr = await devWallet.getChangeAddress();
        const treasuryAddr = await treasuryWallet.getChangeAddress();

        const escrowDatum: Omit<EscrowDatum, "state"> = {
          escrowId: "agency-milestone-e2e",
          client: credentialFromAddress(clientAddr),
          clientAddress: clientAddr,
          agency: credentialFromAddress(agencyAddr),
          arbiter: credentialFromAddress(clientAddr),
          asset: ADA_ASSET,
          amount: 405_000_000n,
          disputeWindowMs: 60_000n,
          waterfall: {
            vaultId: "agency-wf-e2e",
            admin: credentialFromAddress(agencyAddr),
            asset: ADA_ASSET,
            seniorRecipient: expenseAddr,
            seniorCap: 100_000_000n,
            juniorSplits: [
              { recipient: leadAddr, bps: 5_000 },
              { recipient: devAddr, bps: 3_000 },
              { recipient: agencyAddr, bps: 2_000 },
            ],
            protocolFee: 5_000_000n,
            treasuryAddress: treasuryAddr,
          },
        };

        // 1. Fund milestone
        const fundTx = await signAndSubmit(
          await clientContract.fundMilestone(escrowDatum),
        );
        await waitForTx(provider, fundTx);

        const escrowAddr = clientContract.getAddresses().milestoneEscrowAddress;
        const fundedUtxo = (await provider.fetchUTxOs(fundTx)).find(
          (u) => u.output.address === escrowAddr,
        )!;
        expect(fundedUtxo).toBeDefined();

        // 2. Agency submits deliverable
        const nowMs = await chainTime(provider);
        const { tx: submitBuilt, nextDatum } =
          await agencyContract.submitDeliverable({
            escrowUtxo: fundedUtxo,
            datum: { ...escrowDatum, state: { tag: "Funded" } },
            proofHash: "ipfs://bafybeigdeliverableproof",
            nowMs,
          });
        const submitTx = await signAndSubmit(submitBuilt);
        await waitForTx(provider, submitTx);

        const submittedUtxo = (await provider.fetchUTxOs(submitTx)).find(
          (u) => u.output.address === escrowAddr,
        )!;
        expect(submittedUtxo).toBeDefined();

        // 3. Client approves -> atomic waterfall settlement
        const agencyBefore = await lovelaceAt(provider, agencyAddr);
        const { tx: approveBuilt } = await clientContract.approveMilestone({
          escrowUtxo: submittedUtxo,
          datum: nextDatum,
        });
        const approveTx = await signAndSubmit(approveBuilt);
        await waitForTx(provider, approveTx);

        // 405 ADA - 5 ADA fee = 400 ADA -> 100 ADA expense, 150 lead, 90 dev, 60 agency
        expect(await lovelaceAt(provider, treasuryAddr)).toBe(5_000_000n);
        expect(await lovelaceAt(provider, expenseAddr)).toBe(100_000_000n);
        expect(await lovelaceAt(provider, leadAddr)).toBe(150_000_000n);
        expect(await lovelaceAt(provider, devAddr)).toBe(90_000_000n);
        expect(await lovelaceAt(provider, agencyAddr)).toBe(
          agencyBefore + 60_000_000n,
        );
      },
      180_000,
    );

    it(
      "Optimistic AutoRelease after dispute_deadline settles atomically through WaterfallSplit",
      async () => {
        const provider = new YaciProvider(indexerUrl, adminUrl);
        const clientWallet = brewWallet(provider);
        const keeperWallet = brewWallet(provider);
        const expenseWallet = brewWallet(provider);
        const partnerWallet = brewWallet(provider);
        const treasuryWallet = brewWallet(provider);

        await Promise.all([
          clientWallet.init(),
          keeperWallet.init(),
          expenseWallet.init(),
          partnerWallet.init(),
          treasuryWallet.init(),
        ]);

        const clientAddr = await clientWallet.getChangeAddress();
        const keeperAddr = await keeperWallet.getChangeAddress();
        await topupWithRetry(provider, clientAddr, "1000");
        await topupWithRetry(provider, keeperAddr, "50");
        await Promise.all([
          poll(() => provider.fetchAddressUTxOs(clientAddr), (u) => u.length >= 1),
          poll(() => provider.fetchAddressUTxOs(keeperAddr), (u) => u.length >= 1),
        ]);

        const network = await resolveNetwork(
          { network: "preprod", provider: { kind: "yaci", url: indexerUrl, adminUrl } },
          provider,
        );
        const clientContract = new SpillwayContract({
          provider,
          network,
          wallet: clientWallet,
          networkId: 0,
        });
        const keeperContract = new SpillwayContract({
          provider,
          network,
          wallet: keeperWallet,
          networkId: 0,
        });

        const expenseAddr = await expenseWallet.getChangeAddress();
        const partnerAddr = await partnerWallet.getChangeAddress();
        const treasuryAddr = await treasuryWallet.getChangeAddress();

        const escrowDatum: Omit<EscrowDatum, "state"> = {
          escrowId: "autorelease-e2e",
          client: credentialFromAddress(clientAddr),
          clientAddress: clientAddr,
          agency: credentialFromAddress(clientAddr),
          arbiter: credentialFromAddress(clientAddr),
          asset: ADA_ASSET,
          amount: 103_000_000n,
          disputeWindowMs: 2_000n,
          waterfall: {
            vaultId: "autorelease-wf",
            admin: credentialFromAddress(clientAddr),
            asset: ADA_ASSET,
            seniorRecipient: expenseAddr,
            seniorCap: 40_000_000n,
            juniorSplits: [{ recipient: partnerAddr, bps: 10_000 }],
            protocolFee: 3_000_000n,
            treasuryAddress: treasuryAddr,
          },
        };

        const fundTx = await signAndSubmit(
          await clientContract.fundMilestone(escrowDatum),
        );
        await waitForTx(provider, fundTx);

        const escrowAddr = clientContract.getAddresses().milestoneEscrowAddress;
        const fundedUtxo = (await provider.fetchUTxOs(fundTx)).find(
          (u) => u.output.address === escrowAddr,
        )!;

        const nowMs = await chainTime(provider);
        const { tx: subBuilt, nextDatum } =
          await clientContract.submitDeliverable({
            escrowUtxo: fundedUtxo,
            datum: { ...escrowDatum, state: { tag: "Funded" } },
            proofHash: "ipfs://autorelease-proof",
            nowMs,
          });
        const subTx = await signAndSubmit(subBuilt);
        await waitForTx(provider, subTx);

        const submittedUtxo = (await provider.fetchUTxOs(subTx)).find(
          (u) => u.output.address === escrowAddr,
        )!;
        const deadline =
          nextDatum.state.tag === "Submitted"
            ? Number(nextDatum.state.disputeDeadline)
            : 0;
        await waitUntil(provider, deadline + 2000);

        const releaseNow = await chainTime(provider);
        const { tx: relBuilt } = await keeperContract.autoReleaseMilestone({
          escrowUtxo: submittedUtxo,
          datum: nextDatum,
          nowMs: releaseNow,
        });
        const relTx = await signAndSubmit(relBuilt);
        await waitForTx(provider, relTx);

        expect(await lovelaceAt(provider, treasuryAddr)).toBe(3_000_000n);
        expect(await lovelaceAt(provider, expenseAddr)).toBe(40_000_000n);
        expect(await lovelaceAt(provider, partnerAddr)).toBe(60_000_000n);
      },
      180_000,
    );
  },
);
