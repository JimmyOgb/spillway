import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Layers,
  Lock,
  Shield,
  Sparkles,
  Timer,
} from "lucide-react";

import { SpillwaySimulator } from "@/components/SpillwaySimulator";
import { PREPROD_DEPLOYMENT } from "@/lib/preprod";

export default function HomePage() {
  const score = PREPROD_DEPLOYMENT.verifiedSettlementScore;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      {/* Hero */}
      <section className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm sm:p-12">
        <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-semibold text-[#0033ad]">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Cardano Preprod Live · Aiken v1.1.24 + ContractsLibrary</span>
        </div>

        <h1 className="mt-5 max-w-3xl text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
          Fill Expenses First.{" "}
          <span className="text-[#0033ad]">Overflow Revenue Automatically.</span>
        </h1>

        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
          Spillway is a non-custodial Cardano DeFi{" "}
          <strong className="font-semibold text-slate-900">
            Priority Capital Waterfall &amp; Optimistic Milestone Escrow
          </strong>{" "}
          protocol. Multi-owner Stake Pool Operators (SPOs), DAOs, and remote
          agencies lock ADA, USDCx, or USDM so fixed expenses fill{" "}
          <strong>Bucket 1</strong> first, surplus overflows cleanly across the
          Spillway into <strong>Bucket 2</strong> partner splits, and idle ADA
          remains natively staked.
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link
            href="/app#positions"
            className="inline-flex items-center gap-2 rounded-xl bg-[#0033ad] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#002887]"
          >
            Explore Live Preprod Vaults (No Wallet)
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/proof"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            Inspect On-Chain Proof ({Object.keys(PREPROD_DEPLOYMENT.transactions).length} Txs)
          </Link>
        </div>

        {/* Live KPI Strip */}
        <div className="mt-8 grid gap-4 border-t border-slate-100 pt-6 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="text-xs font-medium text-slate-500">
              Deployed Preprod Validators
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              3 Scripts
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              WaterfallSplit · MilestoneEscrow · LinearVesting
            </div>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="text-xs font-medium text-slate-500">
              Verified Settlement Score (Preprod)
            </div>
            <div className="mt-1 text-2xl font-bold text-emerald-700">
              {score.disputeFreeRate}% Dispute-Free
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              {score.completedMilestones} completed ·{" "}
              {(Number(score.totalSettledLovelace) / 1_000_000).toLocaleString()} tADA settled
            </div>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="text-xs font-medium text-slate-500">
              Automated Test Coverage
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              33 Aiken + 14 Vitest + Yaci E2E
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              Happy paths + double-satisfaction &amp; attack tests
            </div>
          </div>
        </div>
      </section>

      {/* How Spillway Works Diagrams */}
      <section className="mt-12">
        <div className="mb-6">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            How Spillway Works in Plain English
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Two composable Cardano eUTxO primitives: a deterministic Two-Bucket
            Waterfall and an Optimistic Milestone Escrow.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Diagram 1: Two-Bucket Spillway */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#0033ad]">
              <Layers className="h-4 w-4" />
              Flow 1 · Two-Bucket Capital Waterfall
            </div>
            <h3 className="mt-1.5 text-lg font-bold text-slate-900">
              Bucket B Wedge: Multi-Owner SPOs &amp; DAOs
            </h3>

            <div className="mt-5 space-y-3">
              {[
                {
                  step: "1",
                  title: "Deposit ADA, USDCx, or USDM",
                  desc: "Epoch rewards or grant tranches lock at WaterfallSplit with an optional Stake Credential so idle ADA earns Ouroboros staking yield.",
                },
                {
                  step: "2",
                  title: "Fill Bucket 1 (Fixed Expense Cap)",
                  desc: "100% of net funds route to senior_recipient (e.g., 400 ADA server ops) first. Partial fills record senior_paid in a continuing UTxO.",
                },
                {
                  step: "3",
                  title: "Spill Overflow into Bucket 2 + Protocol Fee",
                  desc: "Once Bucket 1 is full, excess spills across up to 5 partners by exact basis points (sum = 10,000, dust to index 0) plus flat fee to Treasury.",
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="flex gap-3.5 rounded-xl border border-slate-100 bg-slate-50 p-3.5"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0033ad] text-xs font-bold text-white">
                    {item.step}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {item.title}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Diagram 2: Optimistic Milestone Escrow */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
              <Timer className="h-4 w-4" />
              Flow 2 · Optimistic Milestone Escrow → Waterfall
            </div>
            <h3 className="mt-1.5 text-lg font-bold text-slate-900">
              Bucket A Scale: Remote Agencies &amp; Freelancers
            </h3>

            <div className="mt-5 space-y-3">
              {[
                {
                  step: "1",
                  title: "Funded → Client Locks Principal",
                  desc: "Client deposits milestone payment pointing to the agency's WaterfallSplit config and dispute window (60s demo / 72h production).",
                },
                {
                  step: "2",
                  title: "Submitted → Agency Posts Deliverable Proof",
                  desc: "Agency (or smart_wallet) submits proof_hash, starting the on-chain dispute_deadline countdown.",
                },
                {
                  step: "3",
                  title: "Released → Atomic Waterfall Settlement",
                  desc: "Client Approve, permissionless AutoRelease after deadline, or 2-of-3 Arbiter resolution settles straight through Bucket 1 → Bucket 2 in one tx.",
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="flex gap-3.5 rounded-xl border border-slate-100 bg-slate-50 p-3.5"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                    {item.step}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {item.title}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Simulator */}
      <section className="mt-12">
        <SpillwaySimulator />
      </section>

      {/* Architecture, Security & Revenue Model */}
      <section className="mt-12 grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Lock className="h-4 w-4 text-[#0033ad]" />
            ContractsLibrary Composition
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong>authorization:</strong> Pluggable VerificationKey or
                withdraw-0 <code>smart_wallet</code> M-of-N multisig.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong>withdraw_zero:</strong> Stake-credential registration for
                composable withdraw-0 invocation.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong>vesting/linear:</strong> Streaming unlock schedules
                feeding directly into Spillway vaults.
              </span>
            </li>
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shield className="h-4 w-4 text-[#0033ad]" />
            Enforced Security Invariants
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                Single script-credential input + tagged fee outputs prevent
                double satisfaction.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                Exact <code>bps == 10,000</code>, deterministic dust to index 0,
                and min-ADA + stake-credential preservation.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                Strict <code>is_entirely_after</code> /{" "}
                <code>is_entirely_before</code> deadline bounds.
              </span>
            </li>
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Coins className="h-4 w-4 text-[#0033ad]" />
            3-Engine Revenue Model
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong>Flat Execution Fee:</strong> 3–5 ADA (or stablecoin)
                enforced atomically to Spillway Treasury.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong>Yield-Offset Vaults:</strong> Native Ouroboros ADA
                staking yield on locked ADA offsets protocol fees.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                <strong>B2B SaaS (V2+):</strong> Automated epoch keepers,
                CSV/PDF accounting exports, and payout alerts.
              </span>
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
