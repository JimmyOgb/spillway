"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, FileSpreadsheet, FileText } from "lucide-react";

import {
  downloadSettlementPdf,
  exportSettlementsCsv,
  getAllSettlementRecords,
  type SettlementRecord,
} from "@/lib/receipts";

type SettlementReceiptsSectionProps = {
  recordsOverride?: SettlementRecord[];
};

export function SettlementReceiptsSection({
  recordsOverride,
}: SettlementReceiptsSectionProps) {
  const [records, setRecords] = useState<SettlementRecord[]>([]);

  useEffect(() => {
    setRecords(recordsOverride ?? getAllSettlementRecords());
  }, [recordsOverride]);

  return (
    <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Accountant-Ready Settlement Receipts
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Export itemized Bucket 1 → Bucket 2 → Protocol Fee records as CSV or
            single-page PDF receipts for bookkeeping.
          </p>
        </div>

        <button
          type="button"
          onClick={() => exportSettlementsCsv(records)}
          disabled={records.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
          Export CSV
        </button>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="py-2.5 pr-3">Flow</th>
              <th className="py-2.5 pr-3">Gross</th>
              <th className="py-2.5 pr-3">Bucket 1</th>
              <th className="py-2.5 pr-3">Bucket 2</th>
              <th className="py-2.5 pr-3">Fee</th>
              <th className="py-2.5 pr-3">Status</th>
              <th className="py-2.5 pr-3">Tx</th>
              <th className="py-2.5 text-right">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {records.map((r) => {
              const unit = r.assetSymbol ?? "tADA";
              return (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="py-3 pr-3 font-semibold text-slate-900">
                    {r.flowType}
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-800">
                    {r.grossAda.toFixed(2)} {unit}
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-700">
                    {r.bucket1ExpenseAda.toFixed(2)} {unit}
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-700">
                    {r.bucket2SplitAda.toFixed(2)} {unit}
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-600">
                    {r.protocolFeeAda.toFixed(2)} {unit}
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        r.status === "Settled" || r.status === "Confirmed"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-blue-50 text-[#0033ad]"
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="py-3 pr-3">
                    <a
                      href={r.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[#0033ad] hover:underline"
                    >
                      {r.txHash.slice(0, 10)}...
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void downloadSettlementPdf(r)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition hover:bg-slate-100"
                    >
                      <FileText className="h-3 w-3 text-[#0033ad]" />
                      Download PDF Receipt
                      <Download className="h-3 w-3 text-slate-400" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
