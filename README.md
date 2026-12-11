# Spillway

Non-custodial Cardano DeFi **Priority Capital Waterfall & Optimistic Milestone Escrow** protocol — fill fixed expenses in **Bucket 1** first, overflow surplus across **Bucket 2** partner splits atomically, and keep idle locked ADA natively staked.

| Field | Value |
| :--- | :--- |
| **Team** | `JimmyOgb` (Cardano DevX Hackathon 2026) |
| **Network / Providers** | Cardano Preprod (`networkId = 0`) · Koios Preprod (zero-key default) / Blockfrost / Demeter + Yaci DevKit |
| **WaterfallSplit (Preprod)** | `addr_test1wqefpqfw62j264nr26j8p3ykkkc8wh02dq3v7xwap5z95lgffzur5` (`3290812ed2a4ad566356a470c496b5b0775dea6822cf19dd0d045a7d`) |
| **MilestoneEscrow (Preprod)** | `addr_test1wqdhl9sw4j4ut5vgxj6neyzsj5lwthl3a392qz8uhw9fnystutrjq` (`1b7f960eacabc5d18834b53c9050953ee5dff1ec4aa008fcbb8a9992`) |
| **LinearVesting (Preprod)** | `addr_test1wqj2e2qpdq44khaapzswalng92sy7sgp72gqzgr6usy0cqc6n9tus` (`24aca801682b5b5fbd08a0eefe682aa04f4101f29001207ae408fc03`) |
| **Verified Settlement Tx** | [`bcb1c12848a8d1bca2a7a3d0a691a0234ef60e4b37d2b89ffa20eddf70ea2f3f`](https://preprod.cardanoscan.io/transaction/bcb1c12848a8d1bca2a7a3d0a691a0234ef60e4b37d2b89ffa20eddf70ea2f3f) |
| **Live URL** | [`https://spillway-dusky.vercel.app`](https://spillway-dusky.vercel.app) · [Workspace (`/app`)](https://spillway-dusky.vercel.app/app) · [On-Chain Proof (`/proof`)](https://spillway-dusky.vercel.app/proof) |

---

## Why It Wins & Load-Bearing Sponsor Fit

1. **Real Problem:** Multi-owner Stake Pool Operators (SPOs) splitting 5-day epoch rewards and cross-border agencies billing in ADA/USDCx/USDM currently rely on manual spreadsheets or custodial multisigs to pay fixed server/project costs before splitting net profit.
2. **Load-Bearing Cardano + IOG `ContractsLibrary` Primitives:** Spillway composes `input-output-hk/contracts-library-aiken` (`v0.1.0`) directly: `contracts_library/authorization` (pluggable `VerificationKey` or withdraw-0 `smart_wallet` M-of-N quorum), `contracts_library/withdraw_zero` (`publish` stake-credential registration), and `contracts_library/vesting/linear` (streaming unlock schedules). `MilestoneEscrow` settles atomically through `waterfall_logic` in a single eUTxO transaction.
3. **Revenue Model:** (1) Flat execution fee (3–5 ADA or stablecoin) enforced on-chain to the Spillway Treasury; (2) Yield-Offset Vaults where native Ouroboros staking yield on locked ADA offsets protocol fees; (3) V2+ B2B SaaS keeper & accounting exports.

---

## 60-Second Judge Quick-Check (No Wallet Required)

1. **Launch locally:** Run `just frontend` from the repo root and open `http://localhost:3000`.
2. **Inspect live Preprod proof (`/proof`):** View all 3 deployed Preprod script addresses, hashes, and 9 confirmed Preprod transactions with clickable Cardanoscan links loaded from [`deployments/preprod.json`](deployments/preprod.json).
3. **Inspect live Preprod UTxOs & test the simulator (`/` & `/app`):**
   - On `/`, toggle between **Preset 1 (Multi-Owner SPO Epoch Spillway)** and **Preset 2 (Remote Agency Milestone Escrow)** and drag the deposit slider to watch Bucket 1 fill to 100% before overflow spills into Bucket 2.
   - On `/app`, view live Preprod UTxOs queried via `/api/preprod/state` (Koios Preprod zero-key default) and the agency's **Verified Settlement Score** without connecting a wallet.
4. **Try to Break It (Adversarial Tests):** Run `just test-on-chain` (`aiken check`). The suite executes negative/attack tests including:
   - `fail_double_satisfaction_two_waterfall_inputs` / `fail_double_satisfaction_two_escrow_inputs`: blocked by `count_inputs_at_credential(tx.inputs, own_address.payment_credential) == 1` in [`waterfall_split.ak`](on-chain/validators/waterfall_split.ak) and [`milestone_escrow.ak`](on-chain/validators/milestone_escrow.ak).
   - `fail_missing_fee_tag` / `fail_wrong_fee_recipient`: blocked by `sum_tagged_outputs` requiring `InlineDatum(vault_id | escrow_id)` at `treasury_address` in [`waterfall_logic.ak`](on-chain/lib/spillway/waterfall_logic.ak).
   - `fail_premature_auto_release_before_deadline`: blocked by `interval.is_entirely_after(tx.validity_range, dispute_deadline)` in [`milestone_escrow.ak`](on-chain/validators/milestone_escrow.ak).

---

## Architecture

```mermaid
flowchart LR
  UI["Frontend (Next.js App Router)"] --> API["Preprod State API (/api/preprod/state)"]
  API --> Provider["Koios Preprod / Blockfrost / Demeter"]
  UI --> OffChain["Off-Chain Builders (off-chain/src/spillway)"]
  OffChain --> BP["CIP-57 Blueprint (blueprint/plutus.json)"]
  OffChain --> Contracts["On-Chain Validators (on-chain/validators)"]
  Contracts --> CL["IOG contracts-library-aiken v0.1.0"]
```

- **Contract Boundary:** `on-chain/` compiles to `blueprint/plutus.json`; `off-chain/` consumes the bundled blueprint with zero cross-directory source imports.
- **Provider Seam:** `.env` / `.env.local` selects `yaci` (local devnet), `blockfrost` (judge key), or `koios` (zero-key Preprod fallback) without code changes.
- **Shared Settlement Core:** Both `waterfall_split` and `milestone_escrow` call `validate_settlement` in [`waterfall_logic.ak`](on-chain/lib/spillway/waterfall_logic.ak) so escrow releases settle atomically in one transaction.

---

## Sponsor & Judging Rubric Alignment

| Requirement / Primitive | How It Is Used | Repo Location |
| :--- | :--- | :--- |
| `contracts_library/authorization` | Pluggable `VerificationKey` or withdraw-0 `smart_wallet` M-of-N auth | [`waterfall_split.ak`](on-chain/validators/waterfall_split.ak), [`milestone_escrow.ak`](on-chain/validators/milestone_escrow.ak) |
| `contracts_library/withdraw_zero` | `publish` handler for stake-credential registration | [`waterfall_split.ak`](on-chain/validators/waterfall_split.ak) |
| `contracts_library/vesting/linear` | Linear streaming unlock schedules into Spillway | [`linear_vesting.ak`](on-chain/validators/linear_vesting.ak) |
| Two-Bucket Waterfall | Bucket 1 `senior_cap` → Bucket 2 `10_000` bps split (dust to index 0) + tagged fee | [`waterfall_logic.ak`](on-chain/lib/spillway/waterfall_logic.ak) |
| Optimistic Milestone Escrow | 4-state eUTxO machine (`Funded` → `Submitted` → `Disputed` / `Released`) | [`milestone_escrow.ak`](on-chain/validators/milestone_escrow.ak) |
| MeshJS Off-Chain & Yaci E2E | `SpillwayContract` tx builders + 3 Yaci DevKit E2E tests | [`off-chain/src/spillway/`](off-chain/src/spillway/contract.ts), [`spillway.integration.test.ts`](off-chain/src/spillway.integration.test.ts) |
| Wallet-Free Preprod UI | Live `/`, `/app`, `/proof` + `/api/preprod/state` | [`frontend/src/app/`](frontend/src/app/page.tsx) |

---

## Verifiable Proof, QA Decisions & Scope

1. **Verify It Yourself (Cardano Preprod):**
   - `registerWaterfallWithdraw`: [`0e907f23bca2b0c0c9ed2e85ca2ac62c18e52118ae2bf6bed295711674ced05c`](https://preprod.cardanoscan.io/transaction/0e907f23bca2b0c0c9ed2e85ca2ac62c18e52118ae2bf6bed295711674ced05c)
   - `spoCreateVault`: [`07294ad718f05a8c83bdaaddabb3a451e3eb63b6d00920655271d94a75cbf022`](https://preprod.cardanoscan.io/transaction/07294ad718f05a8c83bdaaddabb3a451e3eb63b6d00920655271d94a75cbf022)
   - `spoDistributeWaterfall`: [`63ba84287cd76763ad79adfb9ed62be97b099910ff5d7d368b3309a428620caf`](https://preprod.cardanoscan.io/transaction/63ba84287cd76763ad79adfb9ed62be97b099910ff5d7d368b3309a428620caf)
   - `spoOpenVault` (live 40 tADA UTxO): [`8df7262cb8b2a311e85995351038ea210c7735d6e4aba28402becea7d27edc4a`](https://preprod.cardanoscan.io/transaction/8df7262cb8b2a311e85995351038ea210c7735d6e4aba28402becea7d27edc4a)
   - `escrowFund`: [`caff54c75902369f6df7a85b05c88e145ce7193db121a333b79218a418ad555c`](https://preprod.cardanoscan.io/transaction/caff54c75902369f6df7a85b05c88e145ce7193db121a333b79218a418ad555c)
   - `escrowSubmit`: [`228ebef8389e57f1bca30672aacacf5b7731c08f1cdea04e1a61d5b375a8de2d`](https://preprod.cardanoscan.io/transaction/228ebef8389e57f1bca30672aacacf5b7731c08f1cdea04e1a61d5b375a8de2d)
   - `escrowApprove` (atomic waterfall): [`bcb1c12848a8d1bca2a7a3d0a691a0234ef60e4b37d2b89ffa20eddf70ea2f3f`](https://preprod.cardanoscan.io/transaction/bcb1c12848a8d1bca2a7a3d0a691a0234ef60e4b37d2b89ffa20eddf70ea2f3f)
   - `escrowOpen` (live 35 tADA UTxO): [`f17913945dd2a84945e73ca19747b0db2862529bf0e32965658350c581aa0318`](https://preprod.cardanoscan.io/transaction/f17913945dd2a84945e73ca19747b0db2862529bf0e32965658350c581aa0318)
   - `linearVestingCreate` (live 20 tADA UTxO): [`5d72c35ec7ebb71450597780a7fe465824a45ff81c096d0f606524109d0216e0`](https://preprod.cardanoscan.io/transaction/5d72c35ec7ebb71450597780a7fe465824a45ff81c096d0f606524109d0216e0)
2. **QA Decisions Enforced in Code:**
   - Conway min-UTxO (`coinsPerUTxOByte`) enforced at `4_500_000n` lovelace on continuing `WaterfallSplit` outputs ([`contract.ts`](off-chain/src/spillway/contract.ts)).
   - 1-second slot boundary alignment in `submitDeliverable` so off-chain `dispute_deadline` matches Plutus `validity_range.lower_bound`.
   - `guard.pubKey` explicitly populates `extra_signatories` for key-authorized spends.
3. **`evidence/`:** `[TO VERIFY: no standalone evidence/ folder; all Preprod artifacts are committed in deployments/preprod.json and verified on Linux CI]`
4. **What's Next (V2+ Roadmap):**
   - Multi-milestone dependency chains and CIP-113 invoice/bond factoring.
   - Secondary Receipt NFT trading for senior/junior waterfall tranches.
   - Automated off-chain epoch distribution keeper & CSV/PDF accounting exports.
   - Portable CIP-68 reputation credentials and third-party Mainnet security audit.

---

## Local Run & Test Suite

```bash
just build      # Compile Aiken validators -> blueprint/plutus.json -> off-chain TypeScript
just test       # Run 33 Aiken tests + 14 Vitest unit tests (+ 3 Yaci DevKit E2E tests on Linux/macOS)
just frontend   # Launch Next.js frontend at http://localhost:3000 against Cardano Preprod
```

- **Environment:** Works out of the box with **Koios Preprod** (zero API key). Optional `BLOCKFROST_PROJECT_ID` or `DEMETER_API_KEY` can be set in `.env.local` (see [`.env.example`](.env.example)).
- **Observed CI / Local Results:** 33/33 Aiken checks passed, 14/14 Vitest unit tests passed, and 3/3 Yaci DevKit E2E tests passed on Linux CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).
