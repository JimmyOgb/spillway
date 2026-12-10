"use client";

import { useMemo, useState } from "react";
import { ArrowDown, CheckCircle2, Droplets, ShieldCheck } from "lucide-react";

import {
  simulateWaterfall,
  SPILLWAY_PRESETS,
  type WaterfallPreset,
} from "@/lib/preprod";

export function SpillwaySimulator() {
  const [selectedId, setSelectedId] = useState<string>(SPILLWAY_PRESETS[0]!.id);
  const preset: WaterfallPreset = useMemo(
    () => SPILLWAY_PRESETS.find((p) => p.id === selectedId) ?? SPILLWAY_PRESETS[0]!,
    [selectedId],
  );
  const [deposit, setDeposit] = useState<number>(preset.defaultDeposit);

  const handlePresetChange = (next: WaterfallPreset) => {
    setSelectedId(next.id);
    setDeposit(next.defaultDeposit);
  };

  const breakdown = useMemo(
    () => simulateWaterfall(preset, deposit, 0),
    [preset, deposit],
  );

  const bucket1Full = !breakdown.requiresContinuingOutput;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-6 md:flex-row md:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#0033ad]">
            <Droplets className="h-3.5 w-3.5" />
            Interactive Spillway Simulator
          </span>
          <h3 className="mt-2 text-xl font-bold tracking-tight text-slate-900">
            Test Bucket 1 → Bucket 2 Overflow Math
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Slide the deposit amount to watch Bucket 1 fill to 100% before excess
            capital spills into Bucket 2 partner splits.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {SPILLWAY_PRESETS.map((p) => {
            const active = p.id === preset.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePresetChange(p)}
                className={`rounded-xl border px-3.5 py-2 text-left text-xs font-semibold transition ${
                  active
                    ? "border-[#0033ad] bg-blue-50 text-[#0033ad]"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <div>{p.badge}</div>
                <div className="mt-0.5 font-normal text-slate-500">
                  {p.title}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Deposit slider */}
      <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Incoming Deposit ({preset.assetSymbol})
            </div>
            <div className="mt-0.5 text-sm text-slate-600">{preset.subtitle}</div>
          </div>
          <div className="text-right">
            <span className="text-2xl font-bold tabular-nums text-slate-900">
              {deposit.toLocaleString()} {preset.assetSymbol}
            </span>
          </div>
        </div>

        <input
          type="range"
          min={preset.protocolFee + 10}
          max={preset.maxDeposit}
          step={50}
          value={deposit}
          onChange={(e) => setDeposit(Number(e.target.value))}
          className="mt-4 h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#0033ad]"
        />
        <div className="mt-1.5 flex justify-between text-xs text-slate-500">
          <span>{preset.protocolFee + 10} {preset.assetSymbol}</span>
          <span>
            Bucket 1 Cap: {preset.seniorCap.toLocaleString()} {preset.assetSymbol}
          </span>
          <span>{preset.maxDeposit.toLocaleString()} {preset.assetSymbol}</span>
        </div>
      </div>

      {/* Two-Bucket Visual */}
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        {/* Bucket 1 */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Step 1 · Priority Bucket 1
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                bucket1Full
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
              }`}
            >
              {bucket1Full ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" /> 100% Filled → Overflowing
                </>
              ) : (
                "Partial Fill (Continuing UTxO)"
              )}
            </span>
          </div>

          <div className="mt-2 text-base font-semibold text-slate-900">
            {preset.seniorLabel}
          </div>

          <div className="mt-4 h-4 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full transition-all duration-300 ${
                bucket1Full ? "bg-emerald-500" : "bg-amber-500"
              }`}
              style={{ width: `${breakdown.seniorProgressPct}%` }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between text-sm">
            <span className="text-slate-600">
              Routed to Senior Recipient:
            </span>
            <span className="font-bold tabular-nums text-slate-900">
              {breakdown.seniorFill.toLocaleString()} /{" "}
              {preset.seniorCap.toLocaleString()} {preset.assetSymbol}
            </span>
          </div>

          <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <div className="flex items-center justify-between">
              <span>Flat Protocol Fee (Tagged Treasury Output)</span>
              <span className="font-semibold text-slate-900">
                {breakdown.protocolFee} {preset.assetSymbol}
              </span>
            </div>
            {preset.disputeWindowLabel && (
              <div className="mt-1 flex items-center justify-between">
                <span>Optimistic Dispute Window</span>
                <span className="font-semibold text-slate-900">
                  {preset.disputeWindowLabel}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Bucket 2 */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Step 2 · Spillway Overflow (Bucket 2)
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-[#0033ad]">
              <ArrowDown className="h-3.5 w-3.5" />
              {breakdown.bucket2Pool.toLocaleString()} {preset.assetSymbol} Pool
            </span>
          </div>

          <div className="mt-2 text-base font-semibold text-slate-900">
            Deterministic Basis-Point Split (Sum = 10,000 bps)
          </div>

          <div className="mt-4 space-y-3">
            {breakdown.juniorPayouts.map((jp, idx) => (
              <div
                key={jp.id}
                className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-sm"
              >
                <div>
                  <span className="font-medium text-slate-800">{jp.label}</span>
                  {idx === 0 && (
                    <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                      +dust
                    </span>
                  )}
                </div>
                <span className="font-bold tabular-nums text-slate-900">
                  {jp.amount.toLocaleString(undefined, {
                    maximumFractionDigits: 6,
                  })}{" "}
                  {preset.assetSymbol}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              Zero stranded lovelace/tokens: integer-division remainder (
              {breakdown.dustAssignedToFirst} micro-units) routes to index 0.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
