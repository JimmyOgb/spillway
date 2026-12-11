import { ExternalLink, ShieldCheck } from "lucide-react";

import { AddressBadge } from "@/components/AddressBadge";
import { SettlementReceiptsSection } from "@/components/SettlementReceiptsSection";
import { PREPROD_DEPLOYMENT } from "@/lib/preprod";

export default function ProofPage() {
  const { addresses, transactions, verifiedSettlementScore } =
    PREPROD_DEPLOYMENT;

  const scripts = [
    {
      name: "WaterfallSplit (spend / withdraw / publish)",
      address: addresses.waterfallAddress,
      hash: addresses.waterfallScriptHash,
      extra: `Reward: ${addresses.waterfallRewardAddress}`,
    },
    {
      name: "MilestoneEscrow (spend)",
      address: addresses.milestoneEscrowAddress,
      hash: addresses.milestoneEscrowScriptHash,
      extra: "4-state eUTxO machine -> atomic WaterfallSplit settlement",
    },
    {
      name: "LinearVesting (contracts_library/vesting/linear)",
      address: addresses.linearVestingAddress,
      hash: addresses.linearVestingScriptHash,
      extra: "Optional streaming unlock feeding into Spillway",
    },
  ];

  const txEntries = Object.entries(transactions);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
          <ShieldCheck className="h-4 w-4" />
          Cardano Preprod · Verified On-Chain Artifacts
        </div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          On-Chain Contracts &amp; Preprod Verification
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Every address, script hash, and transaction below is loaded from{" "}
          <code>deployments/preprod.json</code> and verifiable directly on
          Preprod Cardanoscan without connecting a wallet.
        </p>
      </div>

      {/* Script Addresses */}
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">
          Deployed Preprod Validators (Plutus V3)
        </h2>
        <div className="mt-4 space-y-4">
          {scripts.map((s) => (
            <div
              key={s.hash}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-slate-900">{s.name}</div>
                <AddressBadge value={s.hash} labelOverride="Script Hash" />
              </div>
              <div className="mt-2">
                <AddressBadge value={s.address} />
              </div>
              <div className="mt-1.5 text-xs text-slate-500">{s.extra}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Confirmed Transactions */}
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900">
            Confirmed Preprod Transactions ({txEntries.length})
          </h2>
          <span className="text-xs text-slate-500">
            Settled Volume:{" "}
            {(
              Number(verifiedSettlementScore.totalSettledLovelace) / 1_000_000
            ).toLocaleString()}{" "}
            tADA · {verifiedSettlementScore.disputeFreeRate}% Dispute-Free
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-4">Flow Step</th>
                <th className="py-2.5 pr-4">Transaction Hash</th>
                <th className="py-2.5 text-right">Explorer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {txEntries.map(([name, info]) => (
                <tr key={name} className="hover:bg-slate-50">
                  <td className="py-3 pr-4 font-medium text-slate-900">
                    {name}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {info.txHash}
                  </td>
                  <td className="py-3 text-right">
                    <a
                      href={info.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#0033ad] hover:bg-blue-50"
                    >
                      Cardanoscan
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Accountant CSV & PDF Receipts */}
      <SettlementReceiptsSection />
    </div>
  );
}
