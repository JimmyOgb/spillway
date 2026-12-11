import preprodJson from "../../../deployments/preprod.json";

export type ContactEntry = {
  id: string;
  label: string;
  address: string;
  role: string;
  isDefault?: boolean;
};

const STORAGE_KEY = "spillway_address_book_v1";

export const DEFAULT_CONTACTS: ContactEntry[] = [
  {
    id: "default-treasury",
    label: "Spillway Treasury",
    address: preprodJson.roleAddresses.treasury,
    role: "Protocol Fee Treasury",
    isDefault: true,
  },
  {
    id: "default-spo-ops",
    label: "SPO Ops Wallet",
    address: preprodJson.roleAddresses.seniorRecipient,
    role: "Bucket 1 Ops / Expense",
    isDefault: true,
  },
  {
    id: "default-agency-lead",
    label: "Agency Lead",
    address: preprodJson.roleAddresses.junior1,
    role: "Bucket 2 Partner (50%)",
    isDefault: true,
  },
  {
    id: "default-agency-dev",
    label: "Agency Dev",
    address: preprodJson.roleAddresses.junior2,
    role: "Bucket 2 Partner (30%)",
    isDefault: true,
  },
  {
    id: "default-arbiter",
    label: "Arbiter",
    address: preprodJson.roleAddresses.junior3,
    role: "Escrow Arbiter / Partner (20%)",
    isDefault: true,
  },
  {
    id: "default-client",
    label: "Client",
    address: preprodJson.deployerAddress,
    role: "Escrow Client / Funder",
    isDefault: true,
  },
  {
    id: "default-waterfall",
    label: "Waterfall Vault",
    address: preprodJson.addresses.waterfallAddress,
    role: "Plutus V3 Script",
    isDefault: true,
  },
  {
    id: "default-escrow",
    label: "Milestone Escrow",
    address: preprodJson.addresses.milestoneEscrowAddress,
    role: "Plutus V3 Script",
    isDefault: true,
  },
  {
    id: "default-vesting",
    label: "Linear Vesting",
    address: preprodJson.addresses.linearVestingAddress,
    role: "Plutus V3 Script",
    isDefault: true,
  },
];

const KNOWN_HASH_LABELS: Record<string, string> = {
  [preprodJson.verifiedSettlementScore.agencyHash]: "Spillway Preprod Agency",
  [preprodJson.addresses.waterfallScriptHash]: "Waterfall Vault Script",
  [preprodJson.addresses.milestoneEscrowScriptHash]: "Milestone Escrow Script",
  [preprodJson.addresses.linearVestingScriptHash]: "Linear Vesting Script",
};

export function getContacts(): ContactEntry[] {
  if (typeof window === "undefined") return DEFAULT_CONTACTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONTACTS;
    const custom = JSON.parse(raw) as ContactEntry[];
    if (!Array.isArray(custom)) return DEFAULT_CONTACTS;
    const seen = new Set(DEFAULT_CONTACTS.map((c) => c.id));
    return [
      ...DEFAULT_CONTACTS,
      ...custom.filter((c) => c && c.id && c.label && c.address && !seen.has(c.id)),
    ];
  } catch {
    return DEFAULT_CONTACTS;
  }
}

export function saveCustomContacts(allContacts: ContactEntry[]): void {
  if (typeof window === "undefined") return;
  const custom = allContacts.filter((c) => !c.isDefault);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
}

export function addContact(
  label: string,
  address: string,
  role = "Team Contact",
): ContactEntry[] {
  const trimmedLabel = label.trim();
  const trimmedAddress = address.trim();
  if (!trimmedLabel || !trimmedAddress) {
    throw new Error("Contact label and address are required.");
  }
  if (!trimmedAddress.startsWith("addr_test1") && !trimmedAddress.startsWith("addr1")) {
    throw new Error("Please enter a valid Cardano Bech32 address (addr_test1...).");
  }
  const current = getContacts();
  const next: ContactEntry[] = [
    ...current,
    {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: trimmedLabel,
      address: trimmedAddress,
      role: role.trim() || "Team Contact",
      isDefault: false,
    },
  ];
  saveCustomContacts(next);
  return next;
}

export function removeContact(id: string): ContactEntry[] {
  const current = getContacts();
  const next = current.filter((c) => c.isDefault || c.id !== id);
  saveCustomContacts(next);
  return next;
}

export function lookupAddressLabel(
  addressOrHash: string,
  contacts: ContactEntry[] = DEFAULT_CONTACTS,
): string | null {
  if (!addressOrHash) return null;
  if (KNOWN_HASH_LABELS[addressOrHash]) {
    return KNOWN_HASH_LABELS[addressOrHash];
  }
  const exact = contacts.find((c) => c.address === addressOrHash);
  if (exact) return exact.label;
  return null;
}

export function truncateAddress(value: string, head = 12, tail = 6): string {
  if (!value || value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export type ResolvedAddressHashes = {
  pubKeyHash: string;
  stakeCredentialHash: string;
  scriptHash: string;
};

/**
 * Resolves a standard Cardano Bech32 address (`addr_test1...`) into its
 * underlying payment & stake credential hashes via MeshJS `deserializeAddress`
 * so non-technical users never touch raw 56-char hex hashes.
 */
export async function resolveBech32ToHashes(
  address: string,
): Promise<ResolvedAddressHashes> {
  const trimmed = address.trim();
  if (!trimmed.startsWith("addr_test1") && !trimmed.startsWith("addr1")) {
    throw new Error(`Invalid Cardano address: ${trimmed}`);
  }
  const { deserializeAddress } = await import("@meshsdk/core");
  const parsed = deserializeAddress(trimmed);
  if (!parsed.pubKeyHash && !parsed.scriptHash) {
    throw new Error("Address does not contain a valid payment credential.");
  }
  return {
    pubKeyHash: parsed.pubKeyHash ?? "",
    stakeCredentialHash: parsed.stakeCredentialHash ?? "",
    scriptHash: parsed.scriptHash ?? "",
  };
}
