"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  CURRENCIES,
  isKnownCurrencyCode,
  rankCurrencies,
  type CurrencyOption,
} from "@/lib/currencies";
import "./currency-select.css";

export type CurrencySelectProps = {
  id: string;
  label: string;
  value: string;
  error?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  onChange: (currencyCode: string) => void;
};

export default function CurrencySelect({
  id,
  label,
  value,
  error,
  placeholder = "Select or type 3-letter code (e.g. MYR)",
  required,
  disabled,
  onChange,
}: CurrencySelectProps) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const options = useMemo<Array<CurrencyOption & { score: number }>>(() => {
    const query = value.trim();
    if (!query) {
      return rankCurrencies("", 30);
    }
    const ranked = rankCurrencies(query, 20);
    if (!isFiltering) {
      const seen = new Set(ranked.map((item) => item.code));
      const rest = CURRENCIES.filter((item) => !seen.has(item.code))
        .slice(0, 20)
        .map((item) => ({ ...item, score: 0 }));
      return [...ranked.slice(0, 5), ...rest];
    }
    return ranked;
  }, [value, isFiltering]);

  const topPick = value.trim().length > 0 ? options[0] : undefined;
  const clampedIndex = Math.min(activeIndex, Math.max(options.length - 1, 0));

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setIsFiltering(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  function commitCurrency(code: string) {
    onChange(code.toUpperCase());
    setOpen(false);
    setIsFiltering(false);
    setActiveIndex(0);
  }

  return (
    <div className="inventory-field currency-select-field" ref={wrapRef}>
      <label htmlFor={id}>{label}</label>
      <div className="currency-combobox">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && options[clampedIndex]
              ? `${listId}-option-${options[clampedIndex].code}`
              : undefined
          }
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          value={value}
          maxLength={3}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoComplete="off"
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setActiveIndex(0);
            }
          }}
          onClick={() => {
            if (!disabled) {
              setOpen(true);
            }
          }}
          onChange={(event) => {
            const cleaned = event.target.value
              .replace(/[^a-zA-Z]/g, "")
              .toUpperCase()
              .slice(0, 3);
            setIsFiltering(true);
            setOpen(true);
            setActiveIndex(0);
            onChange(cleaned);
          }}
          onBlur={(event) => {
            if (wrapRef.current?.contains(event.relatedTarget as Node)) {
              return;
            }
            const trimmed = value.trim().toUpperCase();
            if (
              isFiltering &&
              trimmed.length === 3 &&
              !isKnownCurrencyCode(trimmed) &&
              topPick
            ) {
              onChange(topPick.code);
            }
            setOpen(false);
            setIsFiltering(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              if (!open) {
                setOpen(true);
                setActiveIndex(0);
              } else {
                setActiveIndex(
                  (prev) => (prev + 1) % Math.max(options.length, 1),
                );
              }
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              if (!open) {
                setOpen(true);
                setActiveIndex(0);
              } else {
                setActiveIndex(
                  (prev) =>
                    (prev - 1 + Math.max(options.length, 1)) %
                    Math.max(options.length, 1),
                );
              }
            } else if (event.key === "Enter" && open && options[clampedIndex]) {
              event.preventDefault();
              commitCurrency(options[clampedIndex].code);
            } else if (event.key === "Escape" && open) {
              event.preventDefault();
              setOpen(false);
              setIsFiltering(false);
            }
          }}
        />
        {topPick &&
          value.trim().length === 3 &&
          topPick.code !== value.trim().toUpperCase() && (
            <span
              className="currency-combobox-preview"
              title={`Top pick: ${topPick.code} (${topPick.name})`}
            >
              → {topPick.code}
            </span>
          )}
        <button
          type="button"
          className="currency-combobox-toggle"
          aria-label="Toggle currency dropdown"
          tabIndex={-1}
          disabled={disabled}
          onPointerDown={(event) => {
            event.preventDefault();
            if (disabled) return;
            setIsFiltering(false);
            setActiveIndex(0);
            setOpen((prev) => {
              const next = !prev;
              if (next) inputRef.current?.focus();
              return next;
            });
          }}
        >
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </div>
      {open && !disabled && options.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Currency options"
          className="currency-combobox-list"
        >
          {options.map((option, index) => {
            const isTopGuess = index === 0 && value.trim().length > 0;
            return (
              <li
                key={option.code}
                id={`${listId}-option-${option.code}`}
                role="option"
                aria-selected={index === clampedIndex}
                className="currency-combobox-option"
                onPointerEnter={() => setActiveIndex(index)}
                onPointerDown={(event) => {
                  event.preventDefault();
                  commitCurrency(option.code);
                }}
              >
                <span className="currency-combobox-option-main">
                  <span className="currency-combobox-code">{option.code}</span>
                  <span className="currency-combobox-name">{option.name}</span>
                </span>
                {isTopGuess && (
                  <span className="currency-combobox-badge">Top pick</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <small id={`${id}-error`} className="inventory-field-error">
          {error}
        </small>
      )}
    </div>
  );
}
