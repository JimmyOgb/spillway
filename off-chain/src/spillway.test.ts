import { MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import { resolveProviderConfig } from "./node.js";
import {
  ADA_ASSET,
  aggregatePayoutsByAddress,
  computeWaterfallBreakdown,
  credentialFromAddress,
  escrowDatumToPlutusData,
  escrowRedeemerResolveDispute,
  waterfallDatumToPlutusData,
  waterfallRedeemerDistribute,
} from "./spillway/codec.js";
import {
  getSpillwayValidators,
  hasBundledBlueprint,
  SpillwayContract,
} from "./spillway/contract.js";
import { aggregateVerifiedSettlementScore } from "./spillway/indexer.js";
import type { EscrowDatum, WaterfallConfig } from "./spillway/types.js";

const bundled = hasBundledBlueprint();

describe("Spillway off-chain unit tests", () => {
  const addrJunior2 =
    "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
  const addrTreasury =
    "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";

  let addrSenior = addrJunior2;
  let addrJunior1 = addrJunior2;
  let baseConfig: WaterfallConfig;

  beforeAll(async () => {
    const w1 = new MeshWallet({
      networkId: 0,
      key: {
        type: "mnemonic",
        words: [
          "abandon", "abandon", "abandon", "abandon", "abandon", "abandon",
          "abandon", "abandon", "abandon", "abandon", "abandon", "about",
        ],
      },
    });
    await w1.init();
    addrSenior = await w1.getChangeAddress();
    addrJunior1 = addrSenior;
    baseConfig = {
      vaultId: "spo-epoch-42",
      admin: credentialFromAddress(addrSenior),
      asset: ADA_ASSET,
      seniorRecipient: addrSenior,
      seniorCap: 400_000_000n,
      juniorSplits: [
        { recipient: addrJunior1, bps: 5_000 },
        { recipient: addrJunior2, bps: 5_000 },
      ],
      protocolFee: 3_000_000n,
      treasuryAddress: addrTreasury,
    };
  });

  it.runIf(bundled)("loads all 3 Spillway validators from bundled blueprint", () => {
    const v = getSpillwayValidators();
    expect(v.waterfallSplit.length).toBeGreaterThan(0);
    expect(v.milestoneEscrow.length).toBeGreaterThan(0);
    expect(v.linearVesting.length).toBeGreaterThan(0);

    const contract = new SpillwayContract({
      provider: undefined as never,
      wallet: undefined as never,
      network: "preprod",
      networkId: 0,
    });
    const addrs = contract.getAddresses();
    expect(addrs.waterfallAddress.startsWith("addr_test")).toBe(true);
    expect(addrs.milestoneEscrowAddress.startsWith("addr_test")).toBe(true);
    expect(addrs.linearVestingAddress.startsWith("addr_test")).toBe(true);
    expect(addrs.waterfallRewardAddress.startsWith("stake_test")).toBe(true);

    const staked = contract.getAddresses("cc".repeat(28));
    expect(staked.waterfallAddress).not.toBe(addrs.waterfallAddress);
  });

  it("computes Bucket 1 -> Bucket 2 overflow with deterministic dust to index 0", () => {
    const cfg: WaterfallConfig = {
      ...baseConfig,
      seniorCap: 0n,
      protocolFee: 0n,
      juniorSplits: [
        { recipient: addrSenior, bps: 3_333 },
        { recipient: addrJunior2, bps: 3_333 },
        { recipient: addrTreasury, bps: 3_334 },
      ],
    };
    const b = computeWaterfallBreakdown(cfg, 0n, 100_000_003n);
    expect(b.seniorFill).toBe(0n);
    expect(b.bucket2Pool).toBe(100_000_003n);
    expect(b.dustAssignedToFirst).toBe(2n);
    expect(b.juniorPayouts[0]!.amount).toBe(33_330_002n);
    expect(b.juniorPayouts[1]!.amount).toBe(33_330_000n);
    expect(b.juniorPayouts[2]!.amount).toBe(33_340_001n);
    const total = b.juniorPayouts.reduce((s, p) => s + p.amount, 0n);
    expect(total).toBe(100_000_003n);
    expect(b.requiresContinuingOutput).toBe(false);
  });

  it("handles partial Bucket 1 fill and second-tranche overflow", () => {
    const t1 = computeWaterfallBreakdown(baseConfig, 0n, 200_000_000n);
    expect(t1.protocolFee).toBe(3_000_000n);
    expect(t1.seniorFill).toBe(197_000_000n);
    expect(t1.newSeniorPaid).toBe(197_000_000n);
    expect(t1.bucket2Pool).toBe(0n);
    expect(t1.requiresContinuingOutput).toBe(true);

    const t2 = computeWaterfallBreakdown(baseConfig, t1.newSeniorPaid, 500_000_000n);
    expect(t2.seniorFill).toBe(203_000_000n);
    expect(t2.newSeniorPaid).toBe(400_000_000n);
    expect(t2.bucket2Pool).toBe(294_000_000n);
    expect(t2.requiresContinuingOutput).toBe(false);
  });

  it("rejects invalid bps sums and underfunded inputs", () => {
    expect(() =>
      computeWaterfallBreakdown(
        {
          ...baseConfig,
          juniorSplits: [
            { recipient: addrSenior, bps: 5_000 },
            { recipient: addrJunior2, bps: 4_999 },
          ],
        },
        0n,
        10_000_000n,
      ),
    ).toThrow(/10000/);

    expect(() =>
      computeWaterfallBreakdown(baseConfig, 0n, 3_000_000n),
    ).toThrow(/exceed protocolFee/);
  });

  it("aggregates payouts when senior and junior share an address", () => {
    const agg = aggregatePayoutsByAddress(addrSenior, 100n, [
      { recipient: addrSenior, bps: 5_000, amount: 50n },
      { recipient: addrJunior2, bps: 5_000, amount: 50n },
    ]);
    expect(agg).toHaveLength(2);
    expect(agg.find((a) => a.address === addrSenior)?.amount).toBe(150n);
    expect(agg.find((a) => a.address === addrJunior2)?.amount).toBe(50n);
  });

  it("encodes Plutus Data for WaterfallDatum and EscrowDatum", () => {
    const wfData = waterfallDatumToPlutusData({
      config: baseConfig,
      seniorPaid: 0n,
    });
    expect(wfData.alternative).toBe(0);
    expect(wfData.fields).toHaveLength(2);

    const distRdm = waterfallRedeemerDistribute(0);
    expect(distRdm.alternative).toBe(0);

    const escrowDatum: EscrowDatum = {
      escrowId: "escrow-001",
      client: { type: "key", hash: resolvePaymentKeyHash(addrJunior2) },
      clientAddress: addrJunior2,
      agency: { type: "key", hash: resolvePaymentKeyHash(addrSenior) },
      arbiter: { type: "script", hash: "aa".repeat(28) },
      asset: ADA_ASSET,
      amount: 1_000_000_000n,
      disputeWindowMs: 60_000n,
      waterfall: baseConfig,
      state: { tag: "Funded" },
    };
    const escData = escrowDatumToPlutusData(escrowDatum);
    expect(escData.alternative).toBe(0);
    expect(escData.fields).toHaveLength(10);

    const resTrue = escrowRedeemerResolveDispute(true);
    expect(resTrue.alternative).toBe(4);
    expect((resTrue.fields[0] as { alternative: number }).alternative).toBe(1);
  });

  it("resolves yaci, blockfrost, and koios zero-key Preprod providers", () => {
    const yaci = resolveProviderConfig({
      INDEXER_URL: "http://localhost:8080/api/v1/",
      YACI_ADMIN_URL: "http://localhost:10000",
    });
    expect(yaci.provider.kind).toBe("yaci");

    const bf = resolveProviderConfig({
      CARDANO_NETWORK: "preprod",
      BLOCKFROST_PROJECT_ID: "preprodTestKey123",
    });
    expect(bf.network).toBe("preprod");
    expect(bf.provider.kind).toBe("blockfrost");

    const koios = resolveProviderConfig({});
    expect(koios.network).toBe("preprod");
    expect(koios.networkId).toBe(0);
    expect(koios.provider.kind).toBe("koios");
  });

  it("computes Verified Settlement Score accurately", () => {
    const score = aggregateVerifiedSettlementScore("agency_hash_1", [
      {
        agencyHash: "agency_hash_1",
        txHash: "tx1",
        settledLovelace: 4_000_000_000n,
        wasDisputed: false,
      },
      {
        agencyHash: "agency_hash_1",
        txHash: "tx2",
        settledLovelace: 2_000_000_000n,
        wasDisputed: true,
      },
      {
        agencyHash: "other_agency",
        txHash: "tx3",
        settledLovelace: 9_000_000_000n,
        wasDisputed: false,
      },
    ]);
    expect(score.completedMilestones).toBe(2);
    expect(score.totalSettledLovelace).toBe(6_000_000_000n);
    expect(score.disputeFreeMilestones).toBe(1);
    expect(score.disputedMilestones).toBe(1);
    expect(score.disputeFreeRate).toBe(50);
    expect(score.recentTxHashes).toEqual(["tx1", "tx2"]);
  });
});
