"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogOut,
  Wallet,
  X,
} from "lucide-react";

import { AddressBadge } from "@/components/AddressBadge";
import {
  connectCip30Wallet,
  type ConnectedCip30Wallet,
} from "@/lib/preprodTx";

export type InstalledWalletInfo = {
  id: string;
  name: string;
  icon?: string;
};

type WalletContextValue = {
  wallet: ConnectedCip30Wallet | null;
  walletName: string | null;
  address: string | null;
  networkId: number | null;
  balanceLovelace: string | null;
  installedWallets: InstalledWalletInfo[];
  connectingWalletId: string | null;
  error: string | null;
  isModalOpen: boolean;
  openWalletModal: () => void;
  closeWalletModal: () => void;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
};

const WalletContext = createContext<WalletContextValue | null>(null);

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used within a WalletProvider");
  }
  return ctx;
}

const KNOWN_CIP30_KEYS = [
  "lace",
  "eternl",
  "nami",
  "vespr",
  "yoroi",
  "typhon",
  "gerowallet",
  "flint",
  "nufi",
  "begin",
];

function discoverWindowCardanoWallets(): InstalledWalletInfo[] {
  if (typeof window === "undefined") return [];
  const cardano = (
    window as unknown as {
      cardano?: Record<
        string,
        { name?: string; icon?: string; enable?: () => Promise<unknown> }
      >;
    }
  ).cardano;
  if (!cardano || typeof cardano !== "object") return [];

  const keys = Array.from(
    new Set([
      ...KNOWN_CIP30_KEYS.filter((k) => typeof cardano[k]?.enable === "function"),
      ...Object.keys(cardano).filter(
        (k) =>
          k !== "typhoncip30" && typeof cardano[k]?.enable === "function",
      ),
    ]),
  );

  return keys.map((id) => {
    const provider = cardano[id];
    const displayName =
      provider?.name && provider.name.trim().length > 0
        ? provider.name
        : id.charAt(0).toUpperCase() + id.slice(1);
    return {
      id,
      name: displayName,
      icon: typeof provider?.icon === "string" ? provider.icon : undefined,
    };
  });
}

function formatEnableError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (
    lower.includes("user declined") ||
    lower.includes("rejected") ||
    lower.includes("cancel")
  ) {
    return "Connection request was rejected in your wallet.";
  }
  if (lower.includes("locked") || lower.includes("password")) {
    return "Your wallet appears to be locked. Please unlock it and try again.";
  }
  return msg || "Failed to connect CIP-30 wallet.";
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<ConnectedCip30Wallet | null>(null);
  const [installedWallets, setInstalledWallets] = useState<
    InstalledWalletInfo[]
  >([]);
  const [connectingWalletId, setConnectingWalletId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const refreshWallets = useCallback(() => {
    setInstalledWallets(discoverWindowCardanoWallets());
  }, []);

  useEffect(() => {
    refreshWallets();
    const timer = setTimeout(refreshWallets, 600);
    return () => clearTimeout(timer);
  }, [refreshWallets]);

  const openWalletModal = useCallback(() => {
    setError(null);
    refreshWallets();
    setIsModalOpen(true);
  }, [refreshWallets]);

  const closeWalletModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const connect = useCallback(async (walletId: string) => {
    setError(null);
    setConnectingWalletId(walletId);
    try {
      const connected = await connectCip30Wallet(walletId);
      const discovered = discoverWindowCardanoWallets().find(
        (w) => w.id === walletId,
      );
      const normalized: ConnectedCip30Wallet = {
        ...connected,
        name: discovered?.name ?? connected.name,
      };
      setWallet(normalized);
      if (normalized.networkId !== 0) {
        setError(
          `Connected to Mainnet (networkId=${normalized.networkId}). Please switch your wallet to Cardano Preprod (networkId=0).`,
        );
      } else {
        setIsModalOpen(false);
      }
    } catch (err) {
      setError(formatEnableError(err));
    } finally {
      setConnectingWalletId(null);
    }
  }, []);

  const disconnect = useCallback(() => {
    setWallet(null);
    setError(null);
  }, []);

  return (
    <WalletContext.Provider
      value={{
        wallet,
        walletName: wallet?.name ?? null,
        address: wallet?.changeAddress ?? null,
        networkId: wallet?.networkId ?? null,
        balanceLovelace: wallet?.lovelace ?? null,
        installedWallets,
        connectingWalletId,
        error,
        isModalOpen,
        openWalletModal,
        closeWalletModal,
        connect,
        disconnect,
      }}
    >
      {children}

      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="connect-wallet-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="connect-wallet-title"
                  className="text-lg font-bold text-slate-900"
                >
                  Connect Cardano Wallet
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Connect a CIP-30 wallet on{" "}
                  <span className="font-semibold text-slate-700">
                    Cardano Preprod (networkId = 0)
                  </span>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={closeWalletModal}
                aria-label="Close wallet modal"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {wallet && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>{wallet.name} Connected</span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      wallet.networkId === 0
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {wallet.networkId === 0
                      ? "Preprod (0)"
                      : `Mainnet (${wallet.networkId})`}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <AddressBadge
                    value={wallet.changeAddress}
                    showFullLabel={false}
                  />
                  <span className="font-semibold text-slate-800">
                    {(Number(wallet.lovelace) / 1_000_000).toFixed(2)} tADA
                  </span>
                </div>
                <button
                  type="button"
                  onClick={disconnect}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <LogOut className="h-3 w-3" />
                  Disconnect
                </button>
              </div>
            )}

            <div className="mt-4 space-y-2">
              {installedWallets.length > 0 ? (
                installedWallets.map((w) => {
                  const isConnecting = connectingWalletId === w.id;
                  const isActive = wallet?.key === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      disabled={connectingWalletId !== null}
                      onClick={() => void connect(w.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-sm font-semibold text-slate-900 transition hover:border-[#0033ad] hover:bg-blue-50/50 disabled:opacity-60"
                    >
                      <span className="flex items-center gap-3">
                        {w.icon ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={w.icon}
                            alt={w.name}
                            className="h-6 w-6 rounded-md object-contain"
                          />
                        ) : (
                          <Wallet className="h-5 w-5 text-[#0033ad]" />
                        )}
                        <span>{w.name}</span>
                      </span>
                      <span className="text-xs font-semibold text-[#0033ad]">
                        {isConnecting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : isActive ? (
                          "Reconnect"
                        ) : (
                          "Connect"
                        )}
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                  <div className="font-semibold text-slate-900">
                    No Cardano wallet extension detected in this browser
                  </div>
                  <p className="mt-1 text-slate-600">
                    Install a CIP-30 wallet extension, then switch its network
                    to <strong>Cardano Preprod</strong> in settings:
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href="https://www.lace.io"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-[#0033ad] hover:bg-blue-50"
                    >
                      Lace
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href="https://eternl.io"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-[#0033ad] hover:bg-blue-50"
                    >
                      Eternl
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href="https://vespr.xyz"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-[#0033ad] hover:bg-blue-50"
                    >
                      Vespr
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </WalletContext.Provider>
  );
}
