"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import {
  DEFAULT_CONTACTS,
  lookupAddressLabel,
  truncateAddress,
  type ContactEntry,
} from "@/lib/addressBook";

type AddressBadgeProps = {
  value: string;
  labelOverride?: string;
  contacts?: ContactEntry[];
  showFullLabel?: boolean;
  className?: string;
};

export function AddressBadge({
  value,
  labelOverride,
  contacts = DEFAULT_CONTACTS,
  showFullLabel = true,
  className = "",
}: AddressBadgeProps) {
  const [copied, setCopied] = useState(false);
  const resolvedLabel =
    labelOverride ??
    lookupAddressLabel(value, contacts) ??
    (value.startsWith("addr_test1w") ? "Script Address" : "Preprod Address");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <span
      className={`inline-flex flex-wrap items-center gap-1.5 text-xs ${className}`}
    >
      {showFullLabel && (
        <span className="font-semibold text-slate-800">{resolvedLabel}</span>
      )}
      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
        {truncateAddress(value)}
        <button
          type="button"
          onClick={handleCopy}
          title={`Copy ${value}`}
          className="ml-0.5 rounded p-0.5 text-slate-500 transition hover:bg-slate-200 hover:text-slate-900"
        >
          {copied ? (
            <Check className="h-3 w-3 text-emerald-600" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </button>
      </span>
    </span>
  );
}
