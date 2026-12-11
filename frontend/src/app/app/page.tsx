"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Award,
  Bot,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  Wallet,
  Zap,
} from "lucide-react";

import { AddressBadge } from "@/components/AddressBadge";
import { ContactSelect } from "@/components/ContactSelect";
import { SettlementReceiptsSection } from "@/components/SettlementReceiptsSection";
import {
  addContact,
  getContacts,
  lookupAddressLabel,
  removeContact,
  type ContactEntry,
} from "@/lib/addressBook";
import {
  connectCip30Wallet,
  createWaterfallVaultTx,
  decodeWaterfallFromInlineDatumHex,
  distributeWaterfallUtxoTx,
  executeEscrowActionTx,
  fundMilestoneEscrowTx,
  getInstalledCip30Wallets,
  type ConnectedCip30Wallet,
  type TxStatusUpdate,
} from "@/lib/preprodTx";
import {
  appendSessionSettlementRecord,
  getAllSettlementRecords,
  type SettlementRecord,
} from "@/lib/receipts";
import {
  assetOptionToClass,
  computeWaterfallBreakdown,
  type AssetOption,
} from "@/lib/spillwayDatum";
import type { DecodedUtxoSummary } from "@/app/api/preprod/state/route";
import { PREPROD_DEPLOYMENT } from "@/lib/preprod";

const preprodJson = PREPROD_DEPLOYMENT;

type LiveUtxo = {
  txHash: string;
  outputIndex: number;
  lovelace: string;
  hasInlineDatum: boolean;
  inlineDatumHex?: string;
  decoded?: DecodedUtxoSummary | null;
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
  keeperStatus?: {
    eligibleAutoReleaseCount: number;
    readyWaterfallCount: number;
    checkedAt: string;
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

type PartnerRow = {
  id: string;
  recipient: string;
  pct: number;
};

type DistributePreview = {
  utxo: LiveUtxo;
  grossAda: number;
  seniorFillAda: number;
  bucket2Ada: number;
  feeAda: number;
  requiresContinuing: boolean;
  seniorRecipientLabel: string;
};

export default function AppPage() {
  const [state, setState] = useState<PreprodStateResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [contacts, setContacts] = useState<ContactEntry[]>([]);
  const [showContactsPanel, setShowContactsPanel] = useState(false);
  const [newContactLabel, setNewContactLabel] = useState("");
  const [newContactAddress, setNewContactAddress] = useState("");
  const [contactError, setContactError] = useState<string | null>(null);

  const [installedWallets, setInstalledWallets] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [connected, setConnected] = useState<ConnectedCip30Wallet | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  const [txStatus, setTxStatus] = useState<TxStatusUpdate>({
    stage: "idle",
    message: "",
  });
  const [receipts, setReceipts] = useState<SettlementRecord[]>([]);

  // Active form tab
  const [activeTab, setActiveTab] = useState<"waterfall" | "escrow">(
    "waterfall",
  );

  // Waterfall Form State
  const [wfName, setWfName] = useState("spo-epoch-split-live");
  const [wfAsset, setWfAsset] = useState<AssetOption>("tADA");
  const [wfDeposit, setWfDeposit] = useState("25");
  const [wfSeniorRecipient, setWfSeniorRecipient] = useState<string>(
    preprodJson.roleAddresses.seniorRecipient,
  );
  const [wfSeniorCap, setWfSeniorCap] = useState("10");
  const [wfPartners, setWfPartners] = useState<PartnerRow[]>([
    { id: "p1", recipient: preprodJson.roleAddresses.junior1, pct: 50 },
    { id: "p2", recipient: preprodJson.roleAddresses.junior2, pct: 30 },
    { id: "p3", recipient: preprodJson.roleAddresses.junior3, pct: 20 },
  ]);

  // Escrow Form State
  const [escTitle, setEscTitle] = useState("agency-milestone-v1");
  const [escAsset, setEscAsset] = useState<AssetOption>("tADA");
  const [escAgency, setEscAgency] = useState<string>(
    preprodJson.roleAddresses.junior1,
  );
  const [escArbiter, setEscArbiter] = useState<string>(
    preprodJson.roleAddresses.junior3,
  );
  const [escAmount, setEscAmount] = useState("25");
  const [escDisputeWindowMs, setEscDisputeWindowMs] = useState("60000");
  const [escSeniorRecipient, setEscSeniorRecipient] = useState<string>(
    preprodJson.roleAddresses.seniorRecipient,
  );
  const [escSeniorCap, setEscSeniorCap] = useState("10");
  const [escPartners, setEscPartners] = useState<PartnerRow[]>([
    { id: "ep1", recipient: preprodJson.roleAddresses.junior1, pct: 50 },
    { id: "ep2", recipient: preprodJson.roleAddresses.junior2, pct: 30 },
    { id: "ep3", recipient: preprodJson.roleAddresses.junior3, pct: 20 },
  ]);

  // Inline Distribute Preview State
  const [distributePreview, setDistributePreview] =
    useState<DistributePreview | null>(null);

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
    setContacts(getContacts());
    setReceipts(getAllSettlementRecords());
    void fetchState();
    getInstalledCip30Wallets()
      .then((wallets) => setInstalledWallets(wallets))
      .catch(() => setInstalledWallets([]));
  }, [fetchState]);

  const handleConnect = async (walletId: string) => {
    setWalletError(null);
    try {
      const w = await connectCip30Wallet(walletId);
      setConnected(w);
      if (w.networkId !== 0) {
        setWalletError(
          `Connected wallet is on Mainnet (networkId=${w.networkId}). Please switch your wallet to Cardano Preprod (networkId=0) before signing.`,
        );
      }
    } catch (err) {
      setWalletError(
        err instanceof Error ? err.message : "Failed to connect CIP-30 wallet",
      );
    }
  };

  const applyWaterfallPreset = (kind: "spo" | "agency") => {
    if (kind === "spo") {
      setWfName(`spo-epoch-${Math.floor(Date.now() / 1000) % 10000}`);
      setWfAsset("tADA");
      setWfDeposit("25");
      setWfSeniorRecipient(preprodJson.roleAddresses.seniorRecipient);
      setWfSeniorCap("10");
      setWfPartners([
        { id: "p1", recipient: preprodJson.roleAddresses.junior1, pct: 50 },
        { id: "p2", recipient: preprodJson.roleAddresses.junior2, pct: 30 },
        { id: "p3", recipient: preprodJson.roleAddresses.junior3, pct: 20 },
      ]);
    } else {
      setWfName(`agency-split-${Math.floor(Date.now() / 1000) % 10000}`);
      setWfAsset("tADA");
      setWfDeposit("30");
      setWfSeniorRecipient(preprodJson.roleAddresses.seniorRecipient);
      setWfSeniorCap("12");
      setWfPartners([
        { id: "p1", recipient: preprodJson.roleAddresses.junior1, pct: 50 },
        { id: "p2", recipient: preprodJson.roleAddresses.junior2, pct: 30 },
        { id: "p3", recipient: preprodJson.roleAddresses.junior3, pct: 20 },
      ]);
    }
  };

  const wfTotalPct = wfPartners.reduce((s, p) => s + Number(p.pct || 0), 0);
  const escTotalPct = escPartners.reduce((s, p) => s + Number(p.pct || 0), 0);

  const handleCreateWaterfall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected || connected.networkId !== 0) return;
    if (Math.round(wfTotalPct * 100) !== 10_000) return;

    const depositUnits = BigInt(Math.round(Number(wfDeposit) * 1_000_000));
    const capUnits = BigInt(Math.round(Number(wfSeniorCap) * 1_000_000));
    const feeUnits = 3_000_000n;

    try {
      const res = await createWaterfallVaultTx(
        connected,
        {
          vaultId: wfName.trim() || "spillway-vault",
          depositLovelace: depositUnits,
          seniorRecipient: wfSeniorRecipient,
          seniorCapLovelace: capUnits,
          juniorSplits: wfPartners.map((p) => ({
            recipient: p.recipient,
            bps: Math.round(Number(p.pct) * 100),
          })),
          protocolFeeLovelace: feeUnits,
          asset: assetOptionToClass(wfAsset),
        },
        setTxStatus,
      );

      const updated = appendSessionSettlementRecord({
        id: `tx-${res.txHash.slice(0, 12)}`,
        timestamp: new Date().toISOString(),
        flowType: "Waterfall",
        txHash: res.txHash,
        grossAda: Number(wfDeposit),
        assetSymbol: wfAsset,
        bucket1ExpenseAda: 0,
        bucket1RecipientLabel:
          lookupAddressLabel(wfSeniorRecipient, contacts) ?? "Bucket 1 Recipient",
        bucket2SplitAda: 0,
        protocolFeeAda: 0,
        status: "Funded",
        explorerUrl: res.explorerUrl,
      });
      setReceipts(updated);
      setTimeout(() => void fetchState(), 3500);
    } catch {
      // Error state handled by setTxStatus
    }
  };

  const handleFundEscrow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected || connected.networkId !== 0) return;
    if (Math.round(escTotalPct * 100) !== 10_000) return;

    const amountUnits = BigInt(Math.round(Number(escAmount) * 1_000_000));
    const capUnits = BigInt(Math.round(Number(escSeniorCap) * 1_000_000));
    const feeUnits = 3_000_000n;

    try {
      const res = await fundMilestoneEscrowTx(
        connected,
        {
          escrowId: escTitle.trim() || "spillway-escrow",
          agencyAddress: escAgency,
          arbiterAddress: escArbiter,
          amountLovelace: amountUnits,
          disputeWindowMs: BigInt(escDisputeWindowMs),
          seniorRecipient: escSeniorRecipient,
          seniorCapLovelace: capUnits,
          juniorSplits: escPartners.map((p) => ({
            recipient: p.recipient,
            bps: Math.round(Number(p.pct) * 100),
          })),
          protocolFeeLovelace: feeUnits,
          asset: assetOptionToClass(escAsset),
        },
        setTxStatus,
      );

      const updated = appendSessionSettlementRecord({
        id: `tx-${res.txHash.slice(0, 12)}`,
        timestamp: new Date().toISOString(),
        flowType: "Milestone Escrow",
        txHash: res.txHash,
        grossAda: Number(escAmount),
        assetSymbol: escAsset,
        bucket1ExpenseAda: 0,
        bucket1RecipientLabel:
          lookupAddressLabel(escSeniorRecipient, contacts) ?? "Bucket 1 Recipient",
        bucket2SplitAda: 0,
        protocolFeeAda: 0,
        status: "Funded",
        explorerUrl: res.explorerUrl,
      });
      setReceipts(updated);
      setTimeout(() => void fetchState(), 3500);
    } catch {
      // Error state handled by setTxStatus
    }
  };

  const handleOpenDistributePreview = async (utxo: LiveUtxo) => {
    if (!utxo.inlineDatumHex) return;
    try {
      const datum = await decodeWaterfallFromInlineDatumHex(utxo.inlineDatumHex);
      const available = BigInt(utxo.lovelace);
      const breakdown = computeWaterfallBreakdown(
        datum.config,
        datum.seniorPaid,
        available,
      );
      setDistributePreview({
        utxo,
        grossAda: Number(available) / 1_000_000,
        seniorFillAda: Number(breakdown.seniorFill) / 1_000_000,
        bucket2Ada: Number(breakdown.bucket2Pool) / 1_000_000,
        feeAda: Number(breakdown.protocolFee) / 1_000_000,
        requiresContinuing: breakdown.requiresContinuingOutput,
        seniorRecipientLabel:
          lookupAddressLabel(datum.config.seniorRecipient, contacts) ??
          "Bucket 1 Recipient",
      });
    } catch (err) {
      setTxStatus({
        stage: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not compute waterfall preview for this UTxO.",
      });
    }
  };

  const handleConfirmDistribute = async () => {
    const inlineDatumHex = distributePreview?.utxo.inlineDatumHex;
    if (!connected || !distributePreview || !inlineDatumHex) return;
    const { utxo, seniorRecipientLabel } = distributePreview;
    try {
      const res = await distributeWaterfallUtxoTx(
        connected,
        { txHash: utxo.txHash, outputIndex: utxo.outputIndex },
        inlineDatumHex,
        setTxStatus,
      );
      const updated = appendSessionSettlementRecord({
        id: `tx-${res.txHash.slice(0, 12)}`,
        timestamp: new Date().toISOString(),
        flowType: "Waterfall",
        txHash: res.txHash,
        grossAda: Number(res.breakdown.available) / 1_000_000,
        assetSymbol: "tADA",
        bucket1ExpenseAda: Number(res.breakdown.seniorFill) / 1_000_000,
        bucket1RecipientLabel: seniorRecipientLabel,
        bucket2SplitAda: Number(res.breakdown.bucket2Pool) / 1_000_000,
        bucket2Recipients: res.breakdown.juniorPayouts.map((jp) => ({
          label: lookupAddressLabel(jp.recipient, contacts) ?? "Partner",
          bps: jp.bps,
          amountAda: Number(jp.amount) / 1_000_000,
        })),
        protocolFeeAda: Number(res.breakdown.protocolFee) / 1_000_000,
        status: "Settled",
        explorerUrl: res.explorerUrl,
      });
      setReceipts(updated);
      setDistributePreview(null);
      setTimeout(() => void fetchState(), 3500);
    } catch {
      // Handled by setTxStatus
    }
  };

  const handleEscrowAction = async (
    utxo: LiveUtxo,
    action: "submit" | "approve" | "autoRelease" | "cancel",
  ) => {
    if (!connected || !utxo.inlineDatumHex) return;
    try {
      const res = await executeEscrowActionTx(
        connected,
        action,
        { txHash: utxo.txHash, outputIndex: utxo.outputIndex },
        utxo.inlineDatumHex,
        setTxStatus,
      );
      const grossAda = Number(utxo.lovelace) / 1_000_000;
      const updated = appendSessionSettlementRecord({
        id: `tx-${res.txHash.slice(0, 12)}`,
        timestamp: new Date().toISOString(),
        flowType: "Milestone Escrow",
        txHash: res.txHash,
        grossAda,
        assetSymbol: "tADA",
        bucket1ExpenseAda: 0,
        bucket1RecipientLabel: "Escrow Waterfall",
        bucket2SplitAda:
          action === "approve" || action === "autoRelease" ? grossAda : 0,
        protocolFeeAda:
          action === "approve" || action === "autoRelease" ? 3 : 0,
        status:
          action === "approve" || action === "autoRelease"
            ? "Settled"
            : action === "submit"
              ? "Submitted"
              : "Confirmed",
        explorerUrl: res.explorerUrl,
      });
      setReceipts(updated);
      setTimeout(() => void fetchState(), 3500);
    } catch {
      // Handled by setTxStatus
    }
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    setContactError(null);
    try {
      const next = addContact(newContactLabel, newContactAddress);
      setContacts(next);
      setNewContactLabel("");
      setNewContactAddress("");
    } catch (err) {
      setContactError(
        err instanceof Error ? err.message : "Failed to save contact",
      );
    }
  };

  const formatAda = (lovelace: string) =>
    `${(Number(lovelace) / 1_000_000).toLocaleString(undefined, {
      maximumFractionDigits: 2,
    })} tADA`;

  const scriptCards = state?.scripts
    ? [
        {
          kind: "waterfall" as const,
          title: "WaterfallSplit Vaults",
          data: state.scripts.waterfallSplit,
        },
        {
          kind: "escrow" as const,
          title: "MilestoneEscrow UTxOs",
          data: state.scripts.milestoneEscrow,
        },
        {
          kind: "vesting" as const,
          title: "LinearVesting Schedules",
          data: state.scripts.linearVesting,
        },
      ]
    : [];

  const canSignPreprod = Boolean(connected && connected.networkId === 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Header + CIP-30 Wallet Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:flex-row lg:items-center">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#0033ad]">
            Cardano Preprod Workspace
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Capital Waterfalls, Milestone Escrows &amp; Receipts
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Live state from{" "}
            <span className="font-semibold text-slate-800">
              {state?.provider ?? "Preprod · Koios"}
            </span>{" "}
            · Read-only inspection works without a wallet; connect a CIP-30
            Preprod wallet to sign.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowContactsPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Users className="h-3.5 w-3.5 text-[#0033ad]" />
            Address Book ({contacts.length})
          </button>

          <button
            type="button"
            onClick={fetchState}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>

          {connected ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              <div>
                <div className="font-semibold text-emerald-900">
                  {connected.name} ·{" "}
                  {(Number(connected.lovelace) / 1_000_000).toFixed(2)} tADA
                </div>
                <AddressBadge
                  value={connected.changeAddress}
                  labelOverride="Connected Wallet"
                  contacts={contacts}
                  showFullLabel={false}
                />
              </div>
            </div>
          ) : installedWallets.length > 0 ? (
            installedWallets.slice(0, 4).map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => void handleConnect(w.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0033ad] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#002887]"
              >
                <Wallet className="h-3.5 w-3.5" />
                Connect {w.name}
              </button>
            ))
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
              <Wallet className="h-3.5 w-3.5" />
              No CIP-30 Wallet (Read-Only Mode)
            </span>
          )}
        </div>
      </div>

      {walletError && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>{walletError}</span>
        </div>
      )}

      {/* Automation / Keeper Status Banner */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm">
        <div className="flex items-center gap-2.5">
          <Bot className="h-4 w-4 text-[#0033ad]" />
          <span className="font-semibold text-slate-900">
            Automation / Keeper Status:
          </span>
          {state?.keeperStatus ? (
            state.keeperStatus.eligibleAutoReleaseCount > 0 ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800">
                {state.keeperStatus.eligibleAutoReleaseCount} Milestone Ready for
                Permissionless Auto-Release
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                All Escrows Within Window ·{" "}
                {state.keeperStatus.readyWaterfallCount} Waterfall(s) Ready
              </span>
            )
          ) : (
            <span className="text-slate-500">Checking Preprod UTxOs...</span>
          )}
        </div>
        <div className="text-[11px] text-slate-500">
          Run{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
            just keeper
          </code>{" "}
          for headless auto-release
        </div>
      </div>

      {/* Collapsible Address Book Manager */}
      {showContactsPanel && (
        <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Team Address Book (Saved Locally)
            </h2>
            <button
              type="button"
              onClick={() => setShowContactsPanel(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {contacts.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
              >
                <div>
                  <AddressBadge value={c.address} labelOverride={c.label} />
                  <div className="mt-0.5 text-[11px] text-slate-500">{c.role}</div>
                </div>
                {!c.isDefault && (
                  <button
                    type="button"
                    onClick={() => setContacts(removeContact(c.id))}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Remove contact"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <form
            onSubmit={handleAddContact}
            className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
          >
            <input
              type="text"
              value={newContactLabel}
              onChange={(e) => setNewContactLabel(e.target.value)}
              placeholder="Label (e.g. Ops Lead)"
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={newContactAddress}
              onChange={(e) => setNewContactAddress(e.target.value)}
              placeholder="addr_test1..."
              className="min-w-[260px] flex-1 rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Save Contact
            </button>
            {contactError && (
              <div className="w-full text-xs text-red-600">{contactError}</div>
            )}
          </form>
        </section>
      )}

      {/* Transaction Lifecycle Status Toast */}
      {txStatus.stage !== "idle" && (
        <div
          className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            txStatus.stage === "error"
              ? "border-red-200 bg-red-50 text-red-900"
              : txStatus.stage === "confirmed"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-blue-200 bg-blue-50 text-blue-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {txStatus.stage !== "confirmed" && txStatus.stage !== "error" && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            {txStatus.stage === "confirmed" && (
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
            )}
            {txStatus.stage === "error" && (
              <AlertCircle className="h-4 w-4 text-red-700" />
            )}
            <span>{txStatus.message}</span>
          </div>
          {txStatus.explorerUrl && (
            <a
              href={txStatus.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              View on Preprod Cardanoscan
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}

      {/* Interactive CIP-30 Preprod Forms */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("waterfall")}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "waterfall"
                  ? "bg-[#0033ad] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              1. Create Waterfall Vault
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("escrow")}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "escrow"
                  ? "bg-[#0033ad] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              2. Fund Milestone Escrow
            </button>
          </div>

          {activeTab === "waterfall" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500">
                1-Click Presets:
              </span>
              <button
                type="button"
                onClick={() => applyWaterfallPreset("spo")}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Zap className="h-3 w-3 text-[#0033ad]" />
                SPO Epoch Split
              </button>
              <button
                type="button"
                onClick={() => applyWaterfallPreset("agency")}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Zap className="h-3 w-3 text-emerald-600" />
                Agency Profit Split
              </button>
            </div>
          )}
        </div>

        {activeTab === "waterfall" ? (
          <form onSubmit={handleCreateWaterfall} className="mt-5 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Vault Name / Note
                </label>
                <input
                  type="text"
                  value={wfName}
                  onChange={(e) => setWfName(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Settlement Asset
                </label>
                <select
                  value={wfAsset}
                  onChange={(e) => setWfAsset(e.target.value as AssetOption)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="tADA">tADA (Preprod ADA)</option>
                  <option value="USDCx">USDCx (Preprod Test Asset)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Deposit Amount ({wfAsset})
                </label>
                <input
                  type="number"
                  min="6"
                  step="0.5"
                  value={wfDeposit}
                  onChange={(e) => setWfDeposit(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Bucket 1 Expense Cap ({wfAsset})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={wfSeniorCap}
                  onChange={(e) => setWfSeniorCap(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <ContactSelect
              label="Bucket 1 — Senior / Expense Recipient"
              value={wfSeniorRecipient}
              onChange={setWfSeniorRecipient}
              contacts={contacts}
              onContactsUpdated={setContacts}
            />

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900">
                  Bucket 2 — Partner Overflow Splits (1–5 Partners)
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    Math.round(wfTotalPct * 100) === 10_000
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  Total: {wfTotalPct}% ({Math.round(wfTotalPct * 100)} / 10,000
                  bps)
                </span>
              </div>

              <div className="mt-3 space-y-2.5">
                {wfPartners.map((p, idx) => (
                  <div
                    key={p.id}
                    className="grid items-end gap-2 sm:grid-cols-[1fr_110px_36px]"
                  >
                    <ContactSelect
                      label={`Partner ${idx + 1}`}
                      value={p.recipient}
                      onChange={(addr) =>
                        setWfPartners((prev) =>
                          prev.map((row) =>
                            row.id === p.id ? { ...row, recipient: addr } : row,
                          ),
                        )
                      }
                      contacts={contacts}
                      onContactsUpdated={setContacts}
                    />
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Share %
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={p.pct}
                        onChange={(e) =>
                          setWfPartners((prev) =>
                            prev.map((row) =>
                              row.id === p.id
                                ? { ...row, pct: Number(e.target.value) }
                                : row,
                            ),
                          )
                        }
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={wfPartners.length <= 1}
                      onClick={() =>
                        setWfPartners((prev) =>
                          prev.filter((row) => row.id !== p.id),
                        )
                      }
                      className="rounded-xl border border-slate-200 bg-white p-2 text-slate-400 hover:text-red-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              {wfPartners.length < 5 && (
                <button
                  type="button"
                  onClick={() =>
                    setWfPartners((prev) => [
                      ...prev,
                      {
                        id: `p-${Date.now()}`,
                        recipient: preprodJson.roleAddresses.treasury,
                        pct: 0,
                      },
                    ])
                  }
                  className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#0033ad] hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Partner
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                Flat Protocol Fee: <strong>3 {wfAsset}</strong> to{" "}
                <AddressBadge
                  value={preprodJson.roleAddresses.treasury}
                  contacts={contacts}
                />
              </div>
              <button
                type="submit"
                disabled={
                  !canSignPreprod || Math.round(wfTotalPct * 100) !== 10_000
                }
                className="inline-flex items-center gap-2 rounded-xl bg-[#0033ad] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#002887] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {canSignPreprod
                  ? "Create Waterfall Vault (Sign with Wallet)"
                  : "Connect Preprod Wallet to Submit"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleFundEscrow} className="mt-5 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Milestone Title
                </label>
                <input
                  type="text"
                  value={escTitle}
                  onChange={(e) => setEscTitle(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Settlement Asset
                </label>
                <select
                  value={escAsset}
                  onChange={(e) => setEscAsset(e.target.value as AssetOption)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="tADA">tADA (Preprod ADA)</option>
                  <option value="USDCx">USDCx (Preprod Test Asset)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Escrow Amount ({escAsset})
                </label>
                <input
                  type="number"
                  min="6"
                  step="0.5"
                  value={escAmount}
                  onChange={(e) => setEscAmount(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Dispute Window
                </label>
                <select
                  value={escDisputeWindowMs}
                  onChange={(e) => setEscDisputeWindowMs(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="60000">60 seconds — Demo</option>
                  <option value="259200000">72 hours — Standard</option>
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <ContactSelect
                label="Agency Recipient"
                value={escAgency}
                onChange={setEscAgency}
                contacts={contacts}
                onContactsUpdated={setContacts}
              />
              <ContactSelect
                label="Arbiter (Optional 2-of-3)"
                value={escArbiter}
                onChange={setEscArbiter}
                contacts={contacts}
                onContactsUpdated={setContacts}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <ContactSelect
                label="Bucket 1 — Expense Recoupment Recipient"
                value={escSeniorRecipient}
                onChange={setEscSeniorRecipient}
                contacts={contacts}
                onContactsUpdated={setContacts}
              />
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Bucket 1 Expense Cap ({escAsset})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={escSeniorCap}
                  onChange={(e) => setEscSeniorCap(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900">
                  Bucket 2 — Agency Partner Split
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    Math.round(escTotalPct * 100) === 10_000
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  Total: {escTotalPct}% ({Math.round(escTotalPct * 100)} / 10,000
                  bps)
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {escPartners.map((p, idx) => (
                  <div
                    key={p.id}
                    className="grid items-end gap-2 sm:grid-cols-[1fr_110px_36px]"
                  >
                    <ContactSelect
                      label={`Partner ${idx + 1}`}
                      value={p.recipient}
                      onChange={(addr) =>
                        setEscPartners((prev) =>
                          prev.map((row) =>
                            row.id === p.id ? { ...row, recipient: addr } : row,
                          ),
                        )
                      }
                      contacts={contacts}
                      onContactsUpdated={setContacts}
                    />
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Share %
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={p.pct}
                        onChange={(e) =>
                          setEscPartners((prev) =>
                            prev.map((row) =>
                              row.id === p.id
                                ? { ...row, pct: Number(e.target.value) }
                                : row,
                            ),
                          )
                        }
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={escPartners.length <= 1}
                      onClick={() =>
                        setEscPartners((prev) =>
                          prev.filter((row) => row.id !== p.id),
                        )
                      }
                      className="rounded-xl border border-slate-200 bg-white p-2 text-slate-400 hover:text-red-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                Client:{" "}
                {connected ? (
                  <AddressBadge
                    value={connected.changeAddress}
                    labelOverride="Connected Wallet"
                    contacts={contacts}
                  />
                ) : (
                  "Connect wallet to fund"
                )}
              </div>
              <button
                type="submit"
                disabled={
                  !canSignPreprod || Math.round(escTotalPct * 100) !== 10_000
                }
                className="inline-flex items-center gap-2 rounded-xl bg-[#0033ad] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#002887] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {canSignPreprod
                  ? "Fund Milestone Escrow (Sign with Wallet)"
                  : "Connect Preprod Wallet to Fund"}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Distribute Waterfall Preview Modal/Banner */}
      {distributePreview && (
        <div className="mt-6 rounded-2xl border-2 border-[#0033ad] bg-blue-50/70 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Preview Waterfall Distribution ({distributePreview.grossAda.toFixed(2)}{" "}
              tADA)
            </h3>
            <button
              type="button"
              onClick={() => setDistributePreview(null)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-white p-3 text-xs">
              <div className="text-slate-500">
                Bucket 1 ({distributePreview.seniorRecipientLabel})
              </div>
              <div className="mt-1 text-base font-bold text-slate-900">
                {distributePreview.seniorFillAda.toFixed(2)} tADA
              </div>
            </div>
            <div className="rounded-xl bg-white p-3 text-xs">
              <div className="text-slate-500">Bucket 2 (Partner Overflow)</div>
              <div className="mt-1 text-base font-bold text-emerald-700">
                {distributePreview.bucket2Ada.toFixed(2)} tADA
              </div>
            </div>
            <div className="rounded-xl bg-white p-3 text-xs">
              <div className="text-slate-500">Protocol Fee (Treasury)</div>
              <div className="mt-1 text-base font-bold text-slate-900">
                {distributePreview.feeAda.toFixed(2)} tADA
              </div>
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={!canSignPreprod}
              onClick={() => void handleConfirmDistribute()}
              className="rounded-xl bg-[#0033ad] px-4 py-2 text-xs font-semibold text-white hover:bg-[#002887] disabled:opacity-50"
            >
              {canSignPreprod
                ? "Sign & Distribute on Preprod"
                : "Connect Preprod Wallet to Distribute"}
            </button>
          </div>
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
            <AddressBadge
              value={state.verifiedSettlementScore.agencyHash}
              contacts={contacts}
            />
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
                  {state.verifiedSettlementScore.recentTxHashes[0].slice(0, 14)}
                  ...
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
          scriptCards.map(({ kind, title, data }) => (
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
              <div className="mt-1.5">
                <AddressBadge value={data.address} contacts={contacts} />
              </div>

              <div className="mt-4 flex-1 space-y-2.5 border-t border-slate-100 pt-3">
                {data.utxos.length === 0 ? (
                  <p className="text-xs text-slate-500">No active UTxOs.</p>
                ) : (
                  data.utxos.map((u) => (
                    <div
                      key={`${u.txHash}#${u.outputIndex}`}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <a
                          href={`https://preprod.cardanoscan.io/transaction/${u.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono font-semibold text-[#0033ad] hover:underline"
                        >
                          {u.txHash.slice(0, 10)}...#{u.outputIndex}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <span className="font-bold text-slate-900">
                          {formatAda(u.lovelace)}
                        </span>
                      </div>

                      {u.decoded?.kind === "waterfall" && (
                        <div className="mt-2 space-y-2">
                          <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>Vault: {u.decoded.vaultId}</span>
                            <span>
                              Cap:{" "}
                              {(
                                Number(u.decoded.seniorCapLovelace) / 1_000_000
                              ).toFixed(1)}{" "}
                              {u.decoded.assetSymbol}
                            </span>
                          </div>
                          {u.inlineDatumHex && (
                            <button
                              type="button"
                              onClick={() => void handleOpenDistributePreview(u)}
                              className="w-full rounded-lg bg-[#0033ad] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#002887]"
                            >
                              Distribute Waterfall
                            </button>
                          )}
                        </div>
                      )}

                      {u.decoded?.kind === "escrow" && (
                        <div className="mt-2 space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-slate-700">
                              {u.decoded.escrowId}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold ${
                                u.decoded.stateTag === "Submitted"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-blue-100 text-[#0033ad]"
                              }`}
                            >
                              {u.decoded.stateTag}
                            </span>
                          </div>
                          {u.inlineDatumHex && kind === "escrow" && (
                            <div className="flex flex-wrap gap-1.5">
                              {u.decoded.stateTag === "Funded" && (
                                <>
                                  <button
                                    type="button"
                                    disabled={!canSignPreprod}
                                    onClick={() =>
                                      void handleEscrowAction(u, "submit")
                                    }
                                    className="flex-1 rounded-lg bg-[#0033ad] px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-[#002887] disabled:opacity-50"
                                  >
                                    Submit Deliverable
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!canSignPreprod}
                                    onClick={() =>
                                      void handleEscrowAction(u, "cancel")
                                    }
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                  >
                                    Cancel
                                  </button>
                                </>
                              )}
                              {u.decoded.stateTag === "Submitted" && (
                                <>
                                  <button
                                    type="button"
                                    disabled={!canSignPreprod}
                                    onClick={() =>
                                      void handleEscrowAction(u, "approve")
                                    }
                                    className="flex-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    Approve &amp; Settle
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      !canSignPreprod ||
                                      !u.decoded.isAutoReleaseEligible
                                    }
                                    onClick={() =>
                                      void handleEscrowAction(u, "autoRelease")
                                    }
                                    className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                  >
                                    Auto-Release
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          ))
        )}
      </section>

      {/* Accountant CSV & PDF Receipts */}
      <SettlementReceiptsSection recordsOverride={receipts} />
    </div>
  );
}
