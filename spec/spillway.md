# Spillway Protocol Specification

Spillway is a non-custodial Cardano **Priority Capital Waterfall & Optimistic Milestone Escrow** protocol.

## Actors

- **Vault Admin / Agency / SPO**: Controls waterfall configuration via a pluggable `Credential` (typically a `contracts_library/smart_wallet` M-of-N multisig).
- **Senior Recipient**: Receives Bucket 1 fixed expense recoupment up to `senior_cap`.
- **Junior Recipients (1–5)**: Receive Bucket 2 overflow split by basis points (`sum == 10_000`, integer-division dust assigned deterministically to index 0).
- **Client**: Funds `MilestoneEscrow` UTxOs, approves deliverables, or raises a dispute before `dispute_deadline`.
- **Arbiter (2-of-3 Quorum)**: Resolves disputed escrows via `contracts_library/smart_wallet` (`Script` credential) or key `Credential`.
- **Spillway Treasury**: Receives the flat `protocol_fee` atomically on every distribution/release.

## Validators

1. **`waterfall_split` (`on-chain/validators/waterfall_split.ak`)**
   - Composes `contracts_library/withdraw_zero` (`publish` handler) and `contracts_library/authorization`.
   - Enforces Bucket 1 (`senior_cap` fill, updating `senior_paid` in a continuing datum if partially filled) → Bucket 2 (exact `10_000` bps split with dust to index 0) → flat `protocol_fee` to `treasury_address`.
2. **`milestone_escrow` (`on-chain/validators/milestone_escrow.ak`)**
   - 4-state eUTxO machine: `Funded` → `Submitted { proof_hash, dispute_deadline }` → `Disputed` / `Released`.
   - `Approve`, `AutoRelease` (after `dispute_deadline`), and `ResolveDispute { release_to_agency: True }` atomically settle through `waterfall_split` logic in the same transaction.
3. **`linear_vesting` (`on-chain/validators/linear_vesting.ak`)**
   - Thin wrapper over `contracts_library/vesting/linear` (`validate_claim`, `validate_cancel`) for optional linear streaming schedules into Spillway.

## Security Invariants

- Single script-credential input per transaction (prevents same-validator double satisfaction).
- Treasury fee outputs are tagged with `InlineDatum(vault_id)` or `InlineDatum(escrow_id)` and excluded from recipient payout sums (prevents cross-validator and fee/recipient double satisfaction).
- Recipient payouts are aggregated by `Address` before checking transaction outputs.
- Basis points must be `> 0` and sum to `10_000`; `1 <= len(junior_splits) <= 5`.
- Continuing outputs must preserve full script address (payment + stake credential), carry `InlineDatum`, `reference_script == None`, and `>= 2_000_000` lovelace min-ADA.
- `AutoRelease` requires `interval.is_entirely_after(validity_range, dispute_deadline)`.
- `RaiseDispute` requires `interval.is_entirely_before(validity_range, dispute_deadline)`.
