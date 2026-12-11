import type { Metadata } from "next";
import Link from "next/link";

import { Navbar } from "@/components/Navbar";
import { WalletProvider } from "@/components/WalletProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Spillway — Cardano Priority Capital Waterfalls & Milestone Escrow",
  description:
    "Non-custodial Cardano DeFi Priority Capital Waterfall & Optimistic Milestone Escrow protocol built with Aiken, ContractsLibrary, and MeshJS.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#fafbfc] text-slate-900 antialiased">
        <WalletProvider>
          <Navbar />
          <main>{children}</main>
          <footer className="mt-16 border-t border-slate-200 bg-white">
            <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6">
              <div>
                <span className="font-semibold text-slate-800">Spillway</span> ·
                Cardano DevX Hackathon 2026 · Built by{" "}
                <span className="font-semibold text-slate-800">JimmyOgb</span>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <Link href="/" className="hover:text-slate-900">
                  Overview
                </Link>
                <Link href="/app" className="hover:text-slate-900">
                  Workspace
                </Link>
                <Link href="/docs" className="hover:text-slate-900">
                  Docs
                </Link>
                <Link href="/proof" className="hover:text-slate-900">
                  On-Chain Contracts &amp; Verification
                </Link>
                <a
                  href="https://preprod.cardanoscan.io"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-slate-900"
                >
                  Preprod Cardanoscan
                </a>
              </div>
            </div>
          </footer>
        </WalletProvider>
      </body>
    </html>
  );
}
