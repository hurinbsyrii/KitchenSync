"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

export type AdminSelectOption = {
  value: string;
  label: string;
  meta?: string | number;
};

function formatTriggerLabel(opt?: AdminSelectOption, showCount = false) {
  if (!opt) return "Select";
  if (showCount && opt.meta !== undefined) {
    return `${opt.label} (${opt.meta})`;
  }
  return opt.label;
}

export default function AdminSelect({
  value,
  options,
  onChange,
  ariaLabel,
  searchPlaceholder = "Search...",
  searchable,
}: {
  value: string;
  options: AdminSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  searchPlaceholder?: string;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable ?? options.length >= 4;
  const selected = options.find((opt) => opt.value === value) ?? options[0];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.label.toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open && showSearch) {
      window.setTimeout(() => searchRef.current?.focus(), 0);
    }
  }, [open, showSearch]);

  return (
    <div className="ks-admin-dropdown" ref={wrapRef}>
      <button
        type="button"
        className="ks-admin-dropdown-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev);
          if (open) setQuery("");
        }}
      >
        <span>{formatTriggerLabel(selected, !showSearch)}</span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`ks-admin-dropdown-chevron ${open ? "is-open" : ""}`}
        />
      </button>

      {open && (
        <div className="ks-admin-dropdown-panel" role="listbox">
          {showSearch && (
            <div className="ks-admin-dropdown-search">
              <Search size={16} aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
              />
            </div>
          )}
          <div className="ks-admin-dropdown-list">
            {filtered.length ? (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`ks-admin-dropdown-item ${isSelected ? "is-selected" : ""}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      setQuery("");
                    }}
                  >
                    <span className="ks-admin-dropdown-label">
                      {!showSearch && opt.meta !== undefined
                        ? `${opt.label} (${opt.meta})`
                        : opt.label}
                    </span>
                    {!showSearch && isSelected ? (
                      <Check
                        size={16}
                        strokeWidth={2.2}
                        aria-hidden="true"
                        className="ks-admin-dropdown-check"
                      />
                    ) : showSearch && opt.meta !== undefined ? (
                      <span className="ks-admin-dropdown-meta">{opt.meta}</span>
                    ) : null}
                  </button>
                );
              })
            ) : (
              <p className="ks-admin-dropdown-empty">No matches</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
