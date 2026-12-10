"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Award,
  ExternalLink,
  RefreshCw,
  Wallet,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

type LiveUtxo = {
  txHash: string;
  outputIndex: number;
  lovelace: string;
  hasInlineDatum: boolean;
};

type ScriptState = {
  address: string;
  scriptHash: string;
  utxoCount: number;
  lockedLovelace: string;
  utxos: LiveUtxo[];
};

type PreprodStateResponse = {
  ok: boolean;
  network: string;
  provider: string;
  deployedAt?: string;
  error?: string;
  scripts?: {
    waterfallSplit: ScriptState;
    milestoneEscrow: ScriptState;
    linearVesting: ScriptState;
  };
  verifiedSettlementScore: {
    agencyHash: string;
    completedMilestones: number;
    totalSettledLovelace: string;
    disputeFreeMilestones: number;
    disputedMilestones: number;
    disputeFreeRate: number;
    recentTxHashes: string[];
  };
};

type Cip30Api = {
  getNetworkId: () => Promise<number>;
  getChangeAddress: () => Promise<string>;
  getBalance: () => Promise<string>;
};

declare global {
  interface Window {
    cardano?: Record<
      string,
      {
        name?: string;
        icon?: string;
        enable: () => Promise<Cip30Api>;
      }
    >;
  }
}

export default function AppPage() {
  const [state, setState] = useState<PreprodStateResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [availableWallets, setAvailableWallets] = useState<string[]>([]);
  const [connectedWallet, setConnectedWallet] = useState<{
    name: string;
    networkId: number;
    addressHex: string;
  } | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  const fetchState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/preprod/state", { cache: "no-store" });
      const data = (await res.json()) as PreprodStateResponse;
      setState(data);
    } catch {
      setState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchState();
    if (typeof window !== "undefined" && window.cardano) {
      const names = Object.keys(window.cardano).filter(
        (k) => typeof window.cardano?.[k]?.enable === "function",
      );
      setAvailableWallets(names);
    }
  }, [fetchState]);

  const connectWallet = async (walletKey: string) => {
    setWalletError(null);
    try {
      const provider = window.cardano?.[walletKey];
      if (!provider) throw new Error(`Wallet ${walletKey} not found`);
      const api = await provider.enable();
      const networkId = await api.getNetworkId();
      const addressHex = await api.getChangeAddress();
      if (networkId !== 0) {
        setWalletError(
          `Connected wallet is on Mainnet (networkId=${networkId}). Switch your wallet to Cardano Preprod (networkId=0).`,
        );
      }
      setConnectedWallet({
        name: provider.name ?? walletKey,
        networkId,
        addressHex,
      });
    } catch (err) {
      setWalletError(
        err instanceof Error ? err.message : "Failed to connect CIP-30 wallet",
      );
    }
  };

  const formatAda = (lovelace: string) =>
    `${(Number(lovelace) / 1_000_000).toLocaleString(undefined, {
      maximumFractionDigits: 2,
    })} tADA`;

  const scriptCards = state?.scripts
    ? [
        { title: "WaterfallSplit Vaults", data: state.scripts.waterfallSplit },
        { title: "MilestoneEscrow UTxOs", data: state.scripts.milestoneEscrow },
        { title: "LinearVesting Schedules", data: state.scripts.linearVesting },
      ]
    : [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      {/* Header + Wallet Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:flex-row md:items-center">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#0033ad]">
            Live Cardano Preprod Inspector
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Active Vaults, Escrows &amp; Verified Reputation
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Queried live from{" "}
            <span className="font-semibold text-slate-800">
              {state?.provider ?? "Preprod · Koios"}
            </span>{" "}
            — no wallet required to inspect.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={fetchState}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Preprod
          </button>

          {connectedWallet ? (
            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {connectedWallet.name} (networkId={connectedWallet.networkId})
              </span>
            </div>
          ) : availableWallets.length > 0 ? (
            availableWallets.slice(0, 3).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => connectWallet(w)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0033ad] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#002887]"
              >
                <Wallet className="h-3.5 w-3.5" />
                Connect {w}
              </button>
            ))
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600">
              <Wallet className="h-3.5 w-3.5" />
              No CIP-30 Wallet Detected (Read-Only Mode)
            </span>
          )}
        </div>
      </div>

      {walletError && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{walletError}</span>
        </div>
      )}

      {/* Verified Settlement Score */}
      {state?.verifiedSettlementScore && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-emerald-600" />
              <h2 className="text-lg font-bold text-slate-900">
                On-Chain Verified Settlement Score
              </h2>
            </div>
            <span className="rounded bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-600">
              Agency: {state.verifiedSettlementScore.agencyHash}
            </span>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Completed Milestones</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {state.verifiedSettlementScore.completedMilestones}
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Total Settled Volume</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {formatAda(state.verifiedSettlementScore.totalSettledLovelace)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Dispute-Free Rate</div>
              <div className="mt-1 text-2xl font-bold text-emerald-700">
                {state.verifiedSettlementScore.disputeFreeRate}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Latest Settlement Tx</div>
              {state.verifiedSettlementScore.recentTxHashes[0] ? (
                <a
                  href={`https://preprod.cardanoscan.io/transaction/${state.verifiedSettlementScore.recentTxHashes[0]}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#0033ad] hover:underline"
                >
                  {state.verifiedSettlementScore.recentTxHashes[0].slice(0, 14)}...
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : (
                <div className="mt-1 text-sm text-slate-500">—</div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Live Script UTxOs */}
      <section className="mt-6 grid gap-6 lg:grid-cols-3">
        {loading && !state ? (
          <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Querying Cardano Preprod UTxOs...
          </div>
        ) : (
          scriptCards.map(({ title, data }) => (
            <div
              key={data.scriptHash}
              className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">{title}</h3>
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-[#0033ad]">
                  {data.utxoCount} UTxO{data.utxoCount === 1 ? "" : "s"}
                </span>
              </div>

              <div className="mt-2 text-2xl font-bold text-slate-900">
                {formatAda(data.lockedLovelace)}
              </div>
              <div className="mt-1 break-all font-mono text-[11px] text-slate-500">
                {data.address}
              </div>

              <div className="mt-4 flex-1 space-y-2 border-t border-slate-100 pt-3">
                {data.utxos.length === 0 ? (
                  <p className="text-xs text-slate-500">No active UTxOs.</p>
                ) : (
                  data.utxos.map((u) => (
                    <div
                      key={`${u.txHash}#${u.outputIndex}`}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div>
                        <a
                          href={`https://preprod.cardanoscan.io/transaction/${u.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono font-semibold text-[#0033ad] hover:underline"
                        >
                          {u.txHash.slice(0, 10)}...#{u.outputIndex}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <div className="text-[11px] text-slate-500">
                          {u.hasInlineDatum ? "InlineDatum" : "NoDatum"}
                        </div>
                      </div>
                      <span className="font-semibold text-slate-900">
                        {formatAda(u.lovelace)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
