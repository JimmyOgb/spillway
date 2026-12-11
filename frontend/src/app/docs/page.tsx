import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Lock,
  ShieldCheck,
  Timer,
} from "lucide-react";

const FAQS = [
  {
    q: "Does Spillway hold my funds?",
    a: "No. Spillway is 100% non-custodial. Funds sit inside deterministic Aiken Plutus V3 script UTxOs on Cardano, and only the exact rules encoded in the on-chain datum (Bucket 1 cap, Bucket 2 partner percentages, and escrow state) can spend them.",
  },
  {
    q: "What if a client disappears after we deliver work?",
    a: "Once the agency submits deliverable proof, a configurable dispute window starts (e.g., 72 hours in production or 60 seconds in Preprod demo mode). If the client neither approves nor raises a dispute before the deadline, anyone (including the automated keeper) can trigger permissionless Auto-Release.",
  },
  {
    q: "Can I export receipts for my accountant?",
    a: "Yes. Both the Workspace (/app) and On-Chain Verification (/proof) pages include a 1-click Export CSV button for all settlements and a Download PDF Receipt button that generates an itemized single-page breakdown with Cardanoscan links.",
  },
  {
    q: "Can we use stablecoins like USDCx or USDM?",
    a: "Yes. Spillway's validators accept any Cardano AssetClass (ADA or native assets). You can toggle between tADA and USDCx (Preprod Test Asset) directly in the Workspace forms.",
  },
  {
    q: "Do locked ADA vaults still earn Ouroboros staking rewards?",
    a: "Yes. WaterfallSplit supports attaching a stake credential to the script address so idle ADA locked in a vault remains natively staked without giving up non-custodial security.",
  },
  {
    q: "When is Mainnet?",
    a: "Spillway is currently live on Cardano Preprod (networkId = 0) for hackathon judging, security review, and B2B pilot onboarding. Mainnet deployment follows external audit and beta partner sign-off.",
  },
];

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#0033ad]">
          <BookOpen className="h-3.5 w-3.5" />
          Spillway User Guides &amp; Documentation
        </div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          How Spillway Works for SPOs &amp; Agencies
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Automated priority capital waterfalls and optimistic milestone
          escrows on Cardano—without spreadsheets or custodial multisigs.
        </p>
      </div>

      {/* Getting Started (3 Steps) */}
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">
          Getting Started in 3 Steps (Cardano Preprod)
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="text-xs font-bold text-[#0033ad]">Step 1</div>
            <div className="mt-1 text-sm font-bold text-slate-900">
              Install a Cardano Wallet
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Install{" "}
              <a
                href="https://www.lace.io"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#0033ad] underline"
              >
                Lace
              </a>{" "}
              or{" "}
              <a
                href="https://eternl.io"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#0033ad] underline"
              >
                Eternl
              </a>{" "}
              in your browser.
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="text-xs font-bold text-[#0033ad]">Step 2</div>
            <div className="mt-1 text-sm font-bold text-slate-900">
              Switch to Preprod &amp; Fund
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Switch your wallet network to <strong>Cardano Preprod</strong> and
              request free tADA from the{" "}
              <a
                href="https://docs.cardano.org/cardano-testnets/tools/faucet/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#0033ad] underline"
              >
                Preprod Faucet
              </a>
              .
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="text-xs font-bold text-[#0033ad]">Step 3</div>
            <div className="mt-1 text-sm font-bold text-slate-900">
              Launch or Distribute
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Open the{" "}
              <Link
                href="/app"
                className="font-semibold text-[#0033ad] underline"
              >
                Workspace
              </Link>
              , pick a 1-click preset or custom split, sign in your wallet, and
              export CSV/PDF receipts.
            </p>
          </div>
        </div>
      </section>

      {/* Guide 1: SPO Reward Splits */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#0033ad]">
          <CheckCircle2 className="h-4 w-4" />
          Guide 1 · Stake Pool Operators
        </div>
        <h2 className="mt-1 text-lg font-bold text-slate-900">
          Multi-Owner SPO Epoch Reward Splits
        </h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
          <li>
            <strong>Set Bucket 1 (Fixed Ops First):</strong> Enter your bare-metal
            server &amp; relay ops wallet and monthly/epoch cap (e.g., 400 ADA).
            Spillway fills Bucket 1 to 100% before any partner profit is split.
          </li>
          <li>
            <strong>Set Bucket 2 (Co-Owner Overflow):</strong> Add 1–5 partner
            addresses using human-readable Address Book labels totaling exactly
            100% (10,000 bps).
          </li>
          <li>
            <strong>Partial Fills &amp; Native Staking:</strong> If an epoch
            deposit is smaller than the Bucket 1 cap, Spillway pays what is
            available and automatically locks a continuing UTxO tracking{" "}
            <code>senior_paid</code> so the next deposit finishes filling Bucket
            1.
          </li>
        </ol>
      </section>

      {/* Guide 2: Agency Milestone Escrow */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
          <Timer className="h-4 w-4" />
          Guide 2 · Agencies &amp; Freelancers
        </div>
        <h2 className="mt-1 text-lg font-bold text-slate-900">
          Optimistic Milestone Escrow → Atomic Waterfall
        </h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
          <li>
            <strong>Funded:</strong> Client locks milestone funds (tADA or
            USDCx) with the agency&apos;s Bucket 1 expense cap and Bucket 2 team
            split baked into the on-chain datum.
          </li>
          <li>
            <strong>Submitted:</strong> Agency submits deliverable proof on-chain,
            starting the dispute window countdown (60s demo or 72h standard).
          </li>
          <li>
            <strong>Approve, Auto-Release, or 2-of-3 Dispute:</strong> Client
            clicks <strong>Approve &amp; Settle</strong>, or once the deadline
            passes anyone clicks <strong>Auto-Release</strong> (or runs{" "}
            <code>just keeper</code>). If contested before the deadline, the
            client clicks <strong>Raise Dispute</strong> for 2-of-3 arbiter
            resolution.
          </li>
          <li>
            <strong>Atomic Settlement &amp; Reputation:</strong> Settlement
            executes Bucket 1 → Bucket 2 → Protocol Fee in a single transaction
            and contributes to the agency&apos;s{" "}
            <strong>Verified Settlement Score</strong>.
          </li>
        </ol>
      </section>

      {/* Fee Structure & Security */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
          <Lock className="h-4 w-4 text-[#0033ad]" />
          Economics &amp; Security
        </div>
        <h2 className="mt-1 text-lg font-bold text-slate-900">
          Fee Structure &amp; On-Chain Guarantees
        </h2>
        <ul className="mt-3 space-y-2 text-sm text-slate-600">
          <li>
            <strong>Flat Execution Fee:</strong> A predictable flat fee (3–5
            tADA or stablecoin) is enforced on-chain to the Spillway Treasury
            with an inline datum tag preventing double-counting.
          </li>
          <li>
            <strong>Deterministic Dust Rule:</strong> Any indivisible integer
            division remainder (dust) from Bucket 2 basis-point math is assigned
            deterministically to Partner Index 0, matching Aiken&apos;s{" "}
            <code>waterfall_logic.ak</code>.
          </li>
          <li>
            <strong>Non-Custodial Verification:</strong> All 3 Plutus V3 script
            hashes and live Preprod transactions are publicly auditable on the{" "}
            <Link
              href="/proof"
              className="inline-flex items-center gap-1 font-semibold text-[#0033ad] underline"
            >
              On-Chain Contracts &amp; Verification
              <ShieldCheck className="h-3.5 w-3.5" />
            </Link>{" "}
            page.
          </li>
        </ul>
      </section>

      {/* FAQ */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-[#0033ad]" />
          <h2 className="text-lg font-bold text-slate-900">
            Frequently Asked Questions
          </h2>
        </div>
        <div className="mt-4 divide-y divide-slate-100">
          {FAQS.map((item) => (
            <div key={item.q} className="py-3.5">
              <h3 className="text-sm font-bold text-slate-900">{item.q}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {item.a}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap gap-3 border-t border-slate-100 pt-5">
          <Link
            href="/app#positions"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0033ad] px-4 py-2 text-xs font-semibold text-white hover:bg-[#002887]"
          >
            Open Preprod Workspace
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            href="/proof"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            View On-Chain Proof
          </Link>
        </div>
      </section>
    </div>
  );
}
