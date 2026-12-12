# Spillway

**Pay fixed expenses first, then split the leftover profit automatically with built-in milestone escrow for client work.**

Spillway is a non-custodial Cardano payment tool for co-owned Stake Pools, remote agencies, and small teams. Instead of tracking server bills in spreadsheets or chasing co-owners for manual payouts, money flows into a shared vault that covers fixed costs first and splits whatever is left over automatically.

- **Live Preprod Demo:** [spillway-dusky.vercel.app](https://spillway-dusky.vercel.app) · [Workspace (`/app`)](https://spillway-dusky.vercel.app/app) · [User Guides (`/docs`)](https://spillway-dusky.vercel.app/docs) · [On-Chain Proof (`/proof`)](https://spillway-dusky.vercel.app/proof)
- **Pitch & Demo Video (3 min):** [Watch on YouTube](https://youtu.be/28VfvuiIloM) · **Pitch Deck:** [`pitch/spillway-pitch.pdf`](pitch/spillway-pitch.pdf)
- **Team:** `JimmyOgb` (Cardano DevX Hackathon 2026)

---

## How It Works

1. **Two-Bucket Spillway (`waterfall_split`):** Money fills **Bucket 1** (fixed bills like servers, hosting, or base pay) up to a set cap. Once Bucket 1 is full, any extra money automatically overflows into **Bucket 2**, splitting across co-owners by fixed percentages. Idle ADA in the vault stays natively staked on Cardano.
2. **Milestone Escrow (`milestone_escrow`):** Clients lock project funds upfront. When work is delivered, a short review window opens: the client can approve early, raise a dispute if something is wrong, or let the timer expire for automatic release directly into the team's Spillway split.
3. **Keeper & Accountant Receipts:** An optional keeper script checks for vaults ready to distribute, and the web app exports 1-click CSV and PDF receipts for bookkeeping.

---

## Deployed Preprod Contracts

All contracts are deployed on **Cardano Preprod** (`networkId = 0`) and recorded in [`deployments/preprod.json`](deployments/preprod.json):

| Contract | Preprod Script Address | Validator Hash |
| :--- | :--- | :--- |
| **WaterfallSplit** | `addr_test1wqefpqfw62j264nr26j8p3ykkkc8wh02dq3v7xwap5z95lgffzur5` | `3290812ed2a4ad566356a470c496b5b0775dea6822cf19dd0d045a7d` |
| **MilestoneEscrow** | `addr_test1wqdhl9sw4j4ut5vgxj6neyzsj5lwthl3a392qz8uhw9fnystutrjq` | `1b7f960eacabc5d18834b53c9050953ee5dff1ec4aa008fcbb8a9992` |
| **LinearVesting** | `addr_test1wqj2e2qpdq44khaapzswalng92sy7sgp72gqzgr6usy0cqc6n9tus` | `24aca801682b5b5fbd08a0eefe682aa04f4101f29001207ae408fc03` |

- **Minting Policy IDs:** None (Spillway works directly with ADA and existing Cardano native tokens without minting custom tokens).

---

## Verified Preprod Transactions

Every step of the protocol has been executed and confirmed on Cardano Preprod:

- **Register Waterfall Stake Credential (`registerWaterfallWithdraw`):** [`0e907f23bca2b0c0c9ed2e85ca2ac62c18e52118ae2bf6bed295711674ced05c`](https://preprod.cardanoscan.io/transaction/0e907f23bca2b0c0c9ed2e85ca2ac62c18e52118ae2bf6bed295711674ced05c)
- **Create SPO Vault (`spoCreateVault`):** [`07294ad718f05a8c83bdaaddabb3a451e3eb63b6d00920655271d94a75cbf022`](https://preprod.cardanoscan.io/transaction/07294ad718f05a8c83bdaaddabb3a451e3eb63b6d00920655271d94a75cbf022)
- **Distribute Waterfall Payout (`spoDistributeWaterfall`):** [`63ba84287cd76763ad79adfb9ed62be97b099910ff5d7d368b3309a428620caf`](https://preprod.cardanoscan.io/transaction/63ba84287cd76763ad79adfb9ed62be97b099910ff5d7d368b3309a428620caf)
- **Open SPO Vault (`spoOpenVault`):** [`8df7262cb8b2a311e85995351038ea210c7735d6e4aba28402becea7d27edc4a`](https://preprod.cardanoscan.io/transaction/8df7262cb8b2a311e85995351038ea210c7735d6e4aba28402becea7d27edc4a)
- **Fund Milestone Escrow (`escrowFund`):** [`caff54c75902369f6df7a85b05c88e145ce7193db121a333b79218a418ad555c`](https://preprod.cardanoscan.io/transaction/caff54c75902369f6df7a85b05c88e145ce7193db121a333b79218a418ad555c)
- **Submit Milestone Deliverable (`escrowSubmit`):** [`228ebef8389e57f1bca30672aacacf5b7731c08f1cdea04e1a61d5b375a8de2d`](https://preprod.cardanoscan.io/transaction/228ebef8389e57f1bca30672aacacf5b7731c08f1cdea04e1a61d5b375a8de2d)
- **Approve & Settle Escrow (`escrowApprove`):** [`bcb1c12848a8d1bca2a7a3d0a691a0234ef60e4b37d2b89ffa20eddf70ea2f3f`](https://preprod.cardanoscan.io/transaction/bcb1c12848a8d1bca2a7a3d0a691a0234ef60e4b37d2b89ffa20eddf70ea2f3f)
- **Open Milestone Escrow (`escrowOpen`):** [`f17913945dd2a84945e73ca19747b0db2862529bf0e32965658350c581aa0318`](https://preprod.cardanoscan.io/transaction/f17913945dd2a84945e73ca19747b0db2862529bf0e32965658350c581aa0318)
- **Create Linear Vesting Schedule (`linearVestingCreate`):** [`5d72c35ec7ebb71450597780a7fe465824a45ff81c096d0f606524109d0216e0`](https://preprod.cardanoscan.io/transaction/5d72c35ec7ebb71450597780a7fe465824a45ff81c096d0f606524109d0216e0)

---

## How to Run Locally

```bash
just build      # Compile Aiken contracts -> blueprint/plutus.json -> off-chain TypeScript
just test       # Run Aiken contract tests, off-chain unit tests, and integration tests
just frontend   # Start the Next.js web app at http://localhost:3000
```

- **Environment Setup:** Works out of the box with zero API keys using public **Koios Preprod**. If you prefer your own key, copy [`.env.example`](.env.example) (or [`frontend/.env.example`](frontend/.env.example)) to `.env.local` and add a `BLOCKFROST_PROJECT_ID`, `DEMETER_API_KEY`, or `KOIOS_TOKEN`.

---

## How It Makes Money

Spillway uses a simple, predictable business model built for real teams:
1. **Small Flat Fee per Payout:** A flat 3–5 ADA (or stablecoin equivalent) fee whenever a vault distributes, rather than a percentage cut.
2. **B2B Monthly Plan (Mainnet SaaS):** An optional $49–$199/month plan for automated epoch and milestone payouts, email/Telegram alerts, and accountant-ready CSV/PDF reports.
3. **Staking Yield Offset:** Idle ADA waiting in vaults stays natively staked on Cardano, helping offset platform costs for teams.

See the full 7-slide overview in [`pitch/spillway-pitch.pdf`](pitch/spillway-pitch.pdf).

---

## Open-Source Attribution

Spillway builds on the following open-source projects:
- [`cardano-init`](https://github.com/input-output-hk/cardano-init) — initial project scaffolding
- [`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken) — authorization, withdraw-zero, and linear vesting building blocks
- [`aiken-lang/stdlib`](https://github.com/aiken-lang/stdlib) — Aiken standard library
- [`MeshJS`](https://meshjs.dev/) — off-chain transaction building and CIP-30 wallet integration
- [`Next.js`](https://nextjs.org/) — web application framework
- [`jsPDF`](https://github.com/parallax/jsPDF) — client-side PDF receipt generation

All Spillway validators (`waterfall_split`, `milestone_escrow`), test suites, off-chain builders, keeper script, and frontend pages were built fresh for this hackathon.
