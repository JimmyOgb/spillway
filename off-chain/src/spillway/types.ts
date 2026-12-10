export type CredentialSpec =
  | { type: "key"; hash: string }
  | { type: "script"; hash: string };

export type AssetClass = {
  policyId: string;
  /** Hex-encoded asset name (empty string "" for ADA). */
  assetNameHex: string;
};

export type JuniorSplit = {
  recipient: string;
  /** Basis points (1..10000). Sum across all juniorSplits must equal 10_000. */
  bps: number;
};

export type WaterfallConfig = {
  /** UTF-8 or hex vault identifier (encoded as ByteArray on-chain). */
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

export type JuniorPayout = {
  recipient: string;
  bps: number;
  amount: bigint;
};

export type SettlementBreakdown = {
  available: bigint;
  protocolFee: bigint;
  netDistributable: bigint;
  seniorFill: bigint;
  newSeniorPaid: bigint;
  bucket2Pool: bigint;
  juniorPayouts: JuniorPayout[];
  dustAssignedToFirst: bigint;
  requiresContinuingOutput: boolean;
};

export type VerifiedSettlementScore = {
  agencyHash: string;
  completedMilestones: number;
  totalSettledLovelace: bigint;
  disputeFreeMilestones: number;
  disputedMilestones: number;
  disputeFreeRate: number;
  recentTxHashes: string[];
};
