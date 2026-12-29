"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import styles from "./planning-period-select.module.css";

type PlanningPeriodOption = {
  days: number;
  label: string;
  hint: string;
};

function periodHint(days: number) {
  if (days === 7) return "1 week";
  if (days === 14) return "2 weeks";
  if (days === 30) return "1 month";
  return `${days} days`;
}

export default function PlanningPeriodSelect({
  value,
  options,
  onChange,
}: {
  value: number;
  options: readonly number[];
  onChange: (days: number) => void;
}) {
  const id = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const activeOptionRef = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const items = useMemo<PlanningPeriodOption[]>(
    () =>
      options.map((days) => ({
        days,
        label: `${days} days`,
        hint: periodHint(days),
      })),
    [options],
  );
  const search = query.trim().toLowerCase();
  const filtered = items.filter(
    (item) =>
      !search ||
      item.label.toLowerCase().includes(search) ||
      item.hint.toLowerCase().includes(search),
  );
  const activeIndex = Math.min(active, Math.max(filtered.length - 1, 0));
  const activeItem = filtered[activeIndex];

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) activeOptionRef.current?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  function openList() {
    setQuery("");
    setActive(
      Math.max(
        items.findIndex((item) => item.days === value),
        0,
      ),
    );
    setOpen(true);
  }

  function closeList() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function choose(item: PlanningPeriodOption | undefined) {
    if (!item) return;
    if (item.days !== value) onChange(item.days);
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div
      className={styles.planningPeriodSelect}
      ref={wrapRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-label="Planning period"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            openList();
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            closeList();
          }
        }}
      >
        <span>{value} days</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.popover}>
          <div className={styles.search}>
            <Search size={18} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-label="Search planning period"
              aria-expanded="true"
              aria-controls={`${id}-listbox`}
              aria-autocomplete="list"
              aria-activedescendant={
                activeItem ? `${id}-option-${activeItem.days}` : undefined
              }
              placeholder="Search planning period"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((index) =>
                    Math.min(index + 1, Math.max(filtered.length - 1, 0)),
                  );
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((index) => Math.max(index - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  choose(activeItem);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  closeList();
                }
              }}
            />
          </div>
          <ul
            id={`${id}-listbox`}
            className={styles.options}
            role="listbox"
            aria-label="Planning period options"
          >
            {filtered.length === 0 ? (
              <li className={styles.empty} role="presentation">
                No matching planning periods
              </li>
            ) : (
              filtered.map((item, index) => {
                const selected = item.days === value;
                return (
                  <li
                    key={item.days}
                    id={`${id}-option-${item.days}`}
                    ref={index === activeIndex ? activeOptionRef : undefined}
                    role="option"
                    aria-label={item.label}
                    aria-selected={selected}
                  >
                    <div
                      className={styles.option}
                      data-active={index === activeIndex || undefined}
                      data-selected={selected || undefined}
                      onPointerEnter={() => setActive(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(item)}
                    >
                      <span className={styles.optionLabel}>{item.label}</span>
                      {selected ? (
                        <ChevronRight
                          className={styles.optionChevron}
                          size={18}
                          aria-hidden="true"
                        />
                      ) : (
                        <small>{item.hint}</small>
                      )}
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
