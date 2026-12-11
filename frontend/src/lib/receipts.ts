import preprodJson from "../../../deployments/preprod.json";

export type SettlementRecord = {
  id: string;
  timestamp: string;
  flowType: "Waterfall" | "Milestone Escrow" | "Vesting";
  txHash: string;
  grossAda: number;
  assetSymbol?: string;
  bucket1ExpenseAda: number;
  bucket1RecipientLabel: string;
  bucket2SplitAda: number;
  bucket2Recipients?: Array<{ label: string; bps: number; amountAda: number }>;
  protocolFeeAda: number;
  status: "Settled" | "Confirmed" | "Funded" | "Submitted";
  explorerUrl: string;
};

const SESSION_RECEIPTS_KEY = "spillway_session_receipts_v1";

export const SEEDED_SETTLEMENT_RECORDS: SettlementRecord[] = [
  {
    id: "seeded-escrow-approve",
    timestamp: preprodJson.deployedAt,
    flowType: "Milestone Escrow",
    txHash: preprodJson.transactions.escrowApprove.txHash,
    grossAda: 60,
    assetSymbol: "tADA",
    bucket1ExpenseAda: 20,
    bucket1RecipientLabel: "SPO Ops Wallet",
    bucket2SplitAda: 37,
    bucket2Recipients: [
      { label: "Agency Lead", bps: 5000, amountAda: 18.5 },
      { label: "Agency Dev", bps: 3000, amountAda: 11.1 },
      { label: "Arbiter", bps: 2000, amountAda: 7.4 },
    ],
    protocolFeeAda: 3,
    status: "Settled",
    explorerUrl: preprodJson.transactions.escrowApprove.explorerUrl,
  },
  {
    id: "seeded-spo-distribute",
    timestamp: preprodJson.deployedAt,
    flowType: "Waterfall",
    txHash: preprodJson.transactions.spoDistributeWaterfall.txHash,
    grossAda: 50,
    assetSymbol: "tADA",
    bucket1ExpenseAda: 20,
    bucket1RecipientLabel: "SPO Ops Wallet",
    bucket2SplitAda: 27,
    bucket2Recipients: [
      { label: "Agency Lead", bps: 5000, amountAda: 13.5 },
      { label: "Agency Dev", bps: 3000, amountAda: 8.1 },
      { label: "Arbiter", bps: 2000, amountAda: 5.4 },
    ],
    protocolFeeAda: 3,
    status: "Settled",
    explorerUrl: preprodJson.transactions.spoDistributeWaterfall.explorerUrl,
  },
  {
    id: "seeded-spo-open-vault",
    timestamp: preprodJson.deployedAt,
    flowType: "Waterfall",
    txHash: preprodJson.transactions.spoOpenVault.txHash,
    grossAda: 40,
    assetSymbol: "tADA",
    bucket1ExpenseAda: 0,
    bucket1RecipientLabel: "SPO Ops Wallet",
    bucket2SplitAda: 0,
    protocolFeeAda: 0,
    status: "Funded",
    explorerUrl: preprodJson.transactions.spoOpenVault.explorerUrl,
  },
  {
    id: "seeded-escrow-open",
    timestamp: preprodJson.deployedAt,
    flowType: "Milestone Escrow",
    txHash: preprodJson.transactions.escrowOpen.txHash,
    grossAda: 30,
    assetSymbol: "tADA",
    bucket1ExpenseAda: 0,
    bucket1RecipientLabel: "SPO Ops Wallet",
    bucket2SplitAda: 0,
    protocolFeeAda: 0,
    status: "Funded",
    explorerUrl: preprodJson.transactions.escrowOpen.explorerUrl,
  },
];

export function getAllSettlementRecords(): SettlementRecord[] {
  if (typeof window === "undefined") return SEEDED_SETTLEMENT_RECORDS;
  try {
    const raw = window.localStorage.getItem(SESSION_RECEIPTS_KEY);
    if (!raw) return SEEDED_SETTLEMENT_RECORDS;
    const saved = JSON.parse(raw) as SettlementRecord[];
    if (!Array.isArray(saved)) return SEEDED_SETTLEMENT_RECORDS;
    const seen = new Set(saved.map((r) => r.txHash));
    return [
      ...saved,
      ...SEEDED_SETTLEMENT_RECORDS.filter((r) => !seen.has(r.txHash)),
    ];
  } catch {
    return SEEDED_SETTLEMENT_RECORDS;
  }
}

export function appendSessionSettlementRecord(
  record: SettlementRecord,
): SettlementRecord[] {
  const existing = getAllSettlementRecords();
  const filtered = existing.filter((r) => r.txHash !== record.txHash);
  const next = [record, ...filtered];
  if (typeof window !== "undefined") {
    const sessionOnly = next.filter(
      (r) => !SEEDED_SETTLEMENT_RECORDS.some((s) => s.id === r.id),
    );
    window.localStorage.setItem(
      SESSION_RECEIPTS_KEY,
      JSON.stringify(sessionOnly.slice(0, 50)),
    );
  }
  return next;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSettlementsCsv(records: SettlementRecord[]): void {
  const headers = [
    "Date/Timestamp",
    "Flow Type",
    "Tx Hash",
    "Gross (tADA)",
    "Bucket 1 Expense (tADA)",
    "Bucket 2 Partner Split (tADA)",
    "Protocol Fee (tADA)",
    "Status",
    "Cardanoscan URL",
  ];

  const rows = records.map((r) => [
    r.timestamp,
    r.flowType,
    r.txHash,
    r.grossAda.toFixed(2),
    r.bucket1ExpenseAda.toFixed(2),
    r.bucket2SplitAda.toFixed(2),
    r.protocolFeeAda.toFixed(2),
    r.status,
    r.explorerUrl,
  ]);

  const csv = [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "spillway-settlements-preprod.csv";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadSettlementPdf(
  record: SettlementRecord,
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const asset = record.assetSymbol ?? "tADA";

  // Header bar
  doc.setFillColor(0, 51, 173);
  doc.rect(0, 0, 595, 76, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text("SPILLWAY", 44, 36);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Cardano Capital Waterfall & Milestone Settlement Receipt", 44, 54);
  doc.text("Network: Cardano Preprod (networkId = 0)", 365, 36);
  doc.text(`Status: ${record.status}`, 365, 54);

  // Receipt metadata
  doc.setTextColor(15, 23, 42);
  let y = 110;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Receipt Details", 44, y);
  y += 18;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const metaRows: Array<[string, string]> = [
    ["Receipt ID", record.id],
    ["Timestamp", record.timestamp],
    ["Flow Type", record.flowType],
    ["Transaction Hash", record.txHash],
    ["Cardanoscan Verification", record.explorerUrl],
  ];

  for (const [k, v] of metaRows) {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, 44, y);
    doc.setFont("helvetica", "normal");
    doc.text(v, 180, y, { maxWidth: 370 });
    y += 18;
  }

  // Divider
  y += 10;
  doc.setDrawColor(203, 213, 225);
  doc.line(44, y, 551, y);
  y += 24;

  // Itemized Waterfall Breakdown
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Itemized On-Chain Waterfall Breakdown", 44, y);
  y += 20;

  // Table Header
  doc.setFillColor(241, 245, 249);
  doc.rect(44, y - 12, 507, 22, "F");
  doc.setFontSize(9);
  doc.text("Line Item / Priority Bucket", 52, y + 3);
  doc.text("Recipient", 270, y + 3);
  doc.text(`Amount (${asset})`, 470, y + 3);
  y += 24;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);

  const lineItems: Array<[string, string, string]> = [
    [
      "Gross Settlement Input",
      "eUTxO Script Vault",
      `${record.grossAda.toFixed(2)} ${asset}`,
    ],
    [
      "Bucket 1 — Senior / Expense Cap",
      record.bucket1RecipientLabel,
      `${record.bucket1ExpenseAda.toFixed(2)} ${asset}`,
    ],
    [
      "Bucket 2 — Partner Overflow Pool",
      record.bucket2Recipients?.length
        ? `${record.bucket2Recipients.length} Named Partners`
        : "Co-Owner Split",
      `${record.bucket2SplitAda.toFixed(2)} ${asset}`,
    ],
  ];

  if (record.bucket2Recipients?.length) {
    for (const p of record.bucket2Recipients) {
      lineItems.push([
        `   • Partner Share (${(p.bps / 100).toFixed(1)}%)`,
        p.label,
        `${p.amountAda.toFixed(2)} ${asset}`,
      ]);
    }
  }

  lineItems.push([
    "Protocol Execution Fee",
    "Spillway Treasury",
    `${record.protocolFeeAda.toFixed(2)} ${asset}`,
  ]);

  for (const [item, recipient, amt] of lineItems) {
    doc.text(item, 52, y);
    doc.text(recipient, 270, y);
    doc.text(amt, 470, y);
    y += 18;
    doc.setDrawColor(241, 245, 249);
    doc.line(44, y - 6, 551, y - 6);
  }

  // Verified On-Chain Footer
  y += 30;
  doc.setFillColor(236, 253, 245);
  doc.rect(44, y, 507, 46, "F");
  doc.setTextColor(6, 95, 70);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Verified On-Chain · Non-Custodial Cardano Preprod Settlement", 56, y + 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    "This receipt reflects deterministic Plutus V3 eUTxO execution verifiable on Preprod Cardanoscan.",
    56,
    y + 34,
  );

  doc.save(`spillway-receipt-${record.txHash.slice(0, 10)}.pdf`);
}
