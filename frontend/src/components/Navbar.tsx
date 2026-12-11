"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";

import { useWallet } from "@/components/WalletProvider";

export function Navbar() {
  const pathname = usePathname();
  const { wallet, walletName, balanceLovelace, networkId, openWalletModal } =
    useWallet();
  const [providerLabel, setProviderLabel] = useState("Preprod · Koios");
  const [utxoTotal, setUtxoTotal] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/preprod/state")
      .then((r) => r.json())
      .then((data) => {
        if (data?.provider) setProviderLabel(data.provider);
        if (data?.scripts) {
          const count =
            (data.scripts.waterfallSplit?.utxoCount ?? 0) +
            (data.scripts.milestoneEscrow?.utxoCount ?? 0) +
            (data.scripts.linearVesting?.utxoCount ?? 0);
          setUtxoTotal(count);
        }
      })
      .catch(() => {
        // Keep default label
      });
  }, []);

  const navLink = (href: string, label: string) => {
    const active = pathname === href;
    return (
      <Link
        href={href}
        className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
          active
            ? "bg-slate-900 text-white"
            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0033ad] text-sm font-bold text-white shadow-sm">
              S
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold tracking-tight text-slate-900">
                Spillway
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                Cardano Capital Waterfalls
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 sm:flex">
            {navLink("/", "Overview")}
            {navLink("/app", "Workspace")}
            {navLink("/docs", "Docs")}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>{providerLabel}</span>
            {utxoTotal !== null && (
              <span className="hidden border-l border-emerald-200 pl-2 text-emerald-700 md:inline">
                {utxoTotal} Live UTxOs
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={openWalletModal}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-sm transition ${
              wallet
                ? networkId === 0
                  ? "border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                  : "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                : "bg-[#0033ad] text-white hover:bg-[#002887]"
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            {wallet
              ? `${walletName} · ${(Number(balanceLovelace ?? "0") / 1_000_000).toFixed(1)} tADA`
              : "Connect Wallet"}
          </button>
        </div>
      </div>

      {/* Mobile nav */}
      <nav className="flex items-center gap-1 border-t border-slate-100 px-4 py-2 sm:hidden">
        {navLink("/", "Overview")}
        {navLink("/app", "Workspace")}
        {navLink("/docs", "Docs")}
      </nav>
    </header>
  );
}
