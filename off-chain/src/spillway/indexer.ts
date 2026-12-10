import type { IFetcher, UTxO } from "@meshsdk/core";

import type { VerifiedSettlementScore } from "./types.js";

export type SettledMilestoneRecord = {
  agencyHash: string;
  txHash: string;
  settledLovelace: bigint;
  wasDisputed: boolean;
};

/**
 * Pure aggregator that computes an agency's Verified Settlement Score from
 * on-chain `milestone_escrow` settlement records.
 */
export function aggregateVerifiedSettlementScore(
  agencyHash: string,
  records: SettledMilestoneRecord[],
): VerifiedSettlementScore {
  const matching = records.filter((r) => r.agencyHash === agencyHash);
  const completedMilestones = matching.length;
  const totalSettledLovelace = matching.reduce(
    (sum, r) => sum + r.settledLovelace,
    0n,
  );
  const disputedMilestones = matching.filter((r) => r.wasDisputed).length;
  const disputeFreeMilestones = completedMilestones - disputedMilestones;
  const disputeFreeRate =
    completedMilestones === 0
      ? 100
      : Math.round((disputeFreeMilestones / completedMilestones) * 1000) / 10;

  return {
    agencyHash,
    completedMilestones,
    totalSettledLovelace,
    disputeFreeMilestones,
    disputedMilestones,
    disputeFreeRate,
    recentTxHashes: matching.slice(-10).map((r) => r.txHash),
  };
}

/**
 * Read-only helper to inspect live UTxOs at a Spillway script address
 * (works with YaciProvider, BlockfrostProvider, or KoiosProvider).
 */
export async function fetchSpillwayUtxos(
  fetcher: IFetcher,
  scriptAddress: string,
): Promise<UTxO[]> {
  return fetcher.fetchAddressUTxOs(scriptAddress);
}
