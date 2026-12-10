//// Core on-chain types for the Spillway protocol.

use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}

/// Identifies ADA (`policy_id == ""`, `asset_name == ""`) or a Cardano native asset.
pub type AssetClass {
  policy_id: PolicyId,
  asset_name: AssetName,
}

/// A single Bucket 2 partner split in basis points (100 bps = 1%).
pub type JuniorSplit {
  recipient: Address,
  bps: Int,
}

/// Immutable configuration for a Spillway Priority Capital Waterfall.
pub type WaterfallConfig {
  /// Unique vault identifier used to tag fee outputs and prevent double satisfaction.
  vault_id: ByteArray,
  /// Pluggable admin credential (e.g. VerificationKey or contracts_library/smart_wallet Script).
  admin: Credential,
  /// Asset distributed by this waterfall (ADA, USDCx, USDM, etc.).
  asset: AssetClass,
  /// Bucket 1 recipient (fixed expenses / server ops / project costs).
  senior_recipient: Address,
  /// Maximum amount routed to `senior_recipient` before overflow into Bucket 2.
  senior_cap: Int,
  /// Bucket 2 recipients (1 to 5), whose `bps` must sum to 10_000.
  junior_splits: List<JuniorSplit>,
  /// Flat execution fee paid atomically to `treasury_address`.
  protocol_fee: Int,
  /// Spillway protocol treasury address.
  treasury_address: Address,
}

/// On-chain state of a `WaterfallSplit` UTxO.
pub type WaterfallDatum {
  config: WaterfallConfig,
  /// Cumulative amount already paid to `senior_recipient` toward `senior_cap`.
  senior_paid: Int,
}

/// Actions on a `WaterfallSplit` UTxO.
pub type WaterfallRedeemer {
  /// Distribute locked funds through Bucket 1 -> Bucket 2 + protocol fee.
  /// `out_ix` locates the continuing UTxO when Bucket 1 is only partially filled.
  Distribute { out_ix: Int }
  /// Admin-authorized withdrawal or config update.
  AdminWithdraw
}

/// 4-state eUTxO machine for `MilestoneEscrow` (Released is terminal).
pub type EscrowState {
  Funded
  Submitted { proof_hash: ByteArray, dispute_deadline: Int }
  Disputed
}

/// On-chain state of a `MilestoneEscrow` UTxO.
pub type EscrowDatum {
  /// Unique escrow identifier used to tag outputs and prevent double satisfaction.
  escrow_id: ByteArray,
  /// Client authorization credential (VerificationKey or Script).
  client: Credential,
  /// Client refund address (its payment_credential must match `client`).
  client_address: Address,
  /// Agency / freelancer authorization credential (e.g. smart_wallet Script).
  agency: Credential,
  /// 2-of-3 Client/Agency/Arbiter dispute resolution credential (e.g. smart_wallet Script).
  arbiter: Credential,
  /// Locked asset (ADA, USDCx, USDM, etc.).
  asset: AssetClass,
  /// Locked principal amount.
  amount: Int,
  /// Dispute window duration in POSIX milliseconds (e.g. 60_000 for demo, 259_200_000 for 72h).
  dispute_window_ms: Int,
  /// Agency's Spillway Waterfall parameters for atomic settlement on release.
  waterfall: WaterfallConfig,
  /// Current state of the milestone.
  state: EscrowState,
}

/// Actions on a `MilestoneEscrow` UTxO.
pub type EscrowRedeemer {
  /// Agency submits deliverable proof, transitioning Funded -> Submitted.
  SubmitDeliverable { proof_hash: ByteArray, out_ix: Int }
  /// Client approves deliverable, atomically settling through `WaterfallSplit`.
  Approve
  /// Permissionless release once validity_range passes `dispute_deadline`.
  AutoRelease
  /// Client raises dispute strictly before `dispute_deadline`, transitioning Submitted -> Disputed.
  RaiseDispute { out_ix: Int }
  /// Arbiter quorum resolves dispute: release atomically through WaterfallSplit or refund client.
  ResolveDispute { release_to_agency: Bool }
  /// Client cancels while still Funded (before any deliverable is submitted).
  CancelFunded
}
