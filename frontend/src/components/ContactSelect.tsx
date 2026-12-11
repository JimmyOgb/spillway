"use client";

import { useState } from "react";
import { Plus, UserPlus } from "lucide-react";

import {
  addContact,
  truncateAddress,
  type ContactEntry,
} from "@/lib/addressBook";

type ContactSelectProps = {
  label: string;
  value: string;
  onChange: (address: string) => void;
  contacts: ContactEntry[];
  onContactsUpdated: (contacts: ContactEntry[]) => void;
};

export function ContactSelect({
  label,
  value,
  onChange,
  contacts,
  onContactsUpdated,
}: ContactSelectProps) {
  const matched = contacts.find((c) => c.address === value);
  const [customMode, setCustomMode] = useState(!matched && value !== "");
  const [showSave, setShowSave] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleSelectChange = (selected: string) => {
    if (selected === "__custom__") {
      setCustomMode(true);
      onChange("");
    } else {
      setCustomMode(false);
      onChange(selected);
    }
  };

  const handleSaveContact = () => {
    setSaveError(null);
    try {
      const next = addContact(newLabel, value);
      onContactsUpdated(next);
      setNewLabel("");
      setShowSave(false);
      setCustomMode(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save contact");
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-slate-700">{label}</label>
        {customMode && (
          <button
            type="button"
            onClick={() => {
              setCustomMode(false);
              if (contacts[0]) onChange(contacts[0].address);
            }}
            className="text-[11px] font-medium text-[#0033ad] hover:underline"
          >
            Pick from Address Book
          </button>
        )}
      </div>

      {!customMode ? (
        <select
          value={matched ? matched.address : "__custom__"}
          onChange={(e) => handleSelectChange(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0033ad] focus:outline-none"
        >
          {contacts.map((c) => (
            <option key={c.id} value={c.address}>
              {c.label} ({truncateAddress(c.address, 10, 5)})
            </option>
          ))}
          <option value="__custom__">+ Enter custom addr_test1... address</option>
        </select>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder="addr_test1..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0033ad] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowSave((s) => !s)}
              title="Save to Address Book"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Save
            </button>
          </div>

          {showSave && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Contact Name (e.g. Ops Co-Owner)"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              />
              <button
                type="button"
                onClick={handleSaveContact}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0033ad] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#002887]"
              >
                <Plus className="h-3 w-3" />
                Add
              </button>
              {saveError && (
                <div className="w-full text-[11px] text-red-600">{saveError}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
