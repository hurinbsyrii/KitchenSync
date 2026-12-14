"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import type { Ingredient } from "@/lib/backend/types";
import { formatUnitDisplay, parseMeasurementUnit } from "@/lib/units";
import styles from "./ingredient-picker.module.css";

type PickerRow = {
  id: string;
  ingredient: Ingredient;
  text: string;
  parentId?: string;
  children?: PickerRow[];
};

function ingredientUnit(ingredient: Ingredient) {
  const unit = formatUnitDisplay(ingredient.unit);
  if (
    unit.startsWith("part (") &&
    ingredient.name.trim().toLowerCase().endsWith(` · ${unit.toLowerCase()}`)
  ) {
    return "";
  }
  return ingredient.kind === "prepared" && !unit.startsWith("part")
    ? "portions"
    : unit;
}

export default function IngredientPicker({
  label,
  value,
  options,
  invalid,
  groupByKind = false,
  partParents,
  required = false,
  className,
  onChange,
}: {
  label: string;
  value: string;
  options: Ingredient[];
  invalid?: boolean;
  groupByKind?: boolean;
  partParents?: Record<string, string>;
  required?: boolean;
  className?: string;
  onChange: (id: string) => void;
}) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const selected = options.find((o) => o.id === value);
  const selectedUnit = selected && groupByKind ? ingredientUnit(selected) : "";
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const tree = partParents !== undefined;
  const search = query.trim().toLowerCase();
  const ingredientsById = new Map(
    options.map((ingredient) => [ingredient.id, ingredient]),
  );
  const partsByParent = new Map<string, Ingredient[]>();
  const groupedParts = new Set<string>();
  for (const ingredient of options) {
    const parentId = partParents?.[ingredient.id];
    const parent = parentId && ingredientsById.get(parentId);
    if (
      !parent ||
      parent.id === ingredient.id ||
      parseMeasurementUnit(parent.unit).partName
    )
      continue;
    const parts = partsByParent.get(parent.id) ?? [];
    parts.push(ingredient);
    partsByParent.set(parent.id, parts);
    groupedParts.add(ingredient.id);
  }
  const entries: PickerRow[] = options.flatMap((ingredient) => {
    if (groupedParts.has(ingredient.id)) return [];
    const parts = partsByParent.get(ingredient.id);
    if (
      !ingredient.name.toLowerCase().includes(search) &&
      !parts?.some((part) => part.name.toLowerCase().includes(search))
    )
      return [];
    if (!parts)
      return [{ id: ingredient.id, ingredient, text: ingredient.name }];
    const id = `${ingredient.id}-group`;
    return [
      {
        id,
        ingredient,
        text: ingredient.name,
        children: [
          { id: ingredient.id, ingredient, text: "Raw stock", parentId: id },
          ...parts.map((part) => ({
            id: part.id,
            ingredient: part,
            text: parseMeasurementUnit(part.unit).partName || part.name,
            parentId: id,
          })),
        ],
      },
    ];
  });
  const groups = groupByKind
    ? [
        {
          label: "Raw ingredients",
          rows: entries.filter(
            ({ ingredient }) => ingredient.kind !== "prepared",
          ),
        },
        {
          label: "Prepared components",
          rows: entries.filter(
            ({ ingredient }) => ingredient.kind === "prepared",
          ),
        },
      ]
    : [{ label: "", rows: entries }];
  const matches = groups.flatMap((group) =>
    group.rows.flatMap((row) =>
      row.id === expandedId && row.children ? [row, ...row.children] : [row],
    ),
  );
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));
  const activeRow = matches[activeIndex];
  const activeOption = useRef<HTMLLIElement>(null);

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
    if (open) activeOption.current?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  function openList() {
    setQuery("");
    setExpandedId(null);
    setActive(
      tree
        ? 0
        : Math.max(
            options.findIndex((option) => option.id === value),
            0,
          ),
    );
    setOpen(true);
  }

  function choose(option: Ingredient | undefined) {
    if (!option) return;
    onChange(option.id);
    setOpen(false);
    buttonRef.current?.focus();
  }

  function toggleGroup(row: PickerRow, expand: boolean) {
    const index = matches.findIndex(({ id }) => id === row.id);
    const previous = matches.find((entry) => entry.id === expandedId);
    const previousIndex = previous ? matches.indexOf(previous) : -1;
    const removed =
      previous && previous.id !== row.id && previousIndex < index
        ? (previous.children?.length ?? 0)
        : 0;
    setActive(index - removed);
    setExpandedId(expand ? row.id : null);
  }

  function activate(row: PickerRow | undefined) {
    if (!row) return;
    if (row.children) toggleGroup(row, row.id !== expandedId);
    else choose(row.ingredient);
  }

  function renderRow(row: PickerRow) {
    const { ingredient, id, text, children } = row;
    const index = matches.indexOf(row);
    const expanded = children ? id === expandedId : undefined;
    const unit = children ? "" : ingredientUnit(ingredient);
    return (
      <li
        key={id}
        id={`${listId}-${id}`}
        ref={index === activeIndex ? activeOption : undefined}
        role={tree ? "treeitem" : "option"}
        aria-label={children ? text : undefined}
        aria-expanded={expanded}
        aria-selected={children ? undefined : ingredient.id === value}
      >
        <div
          className={styles.pickerOption}
          data-active={index === activeIndex || undefined}
          onPointerEnter={() => setActive(index)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => activate(row)}
        >
          <span>{text}</span>
          {children && (
            <ChevronDown
              className={styles.pickerDisclosure}
              size={15}
              aria-hidden="true"
            />
          )}
          {unit && <small>{unit}</small>}
          {!children && ingredient.id === value && (
            <Check size={15} aria-hidden="true" />
          )}
        </div>
        {expanded && (
          <ul
            className={`${styles.pickerGroup} ${styles.pickerParts}`}
            role="group"
          >
            {children?.map(renderRow)}
          </ul>
        )}
      </li>
    );
  }

  return (
    <div
      className={className ? `${styles.picker} ${className}` : styles.picker}
      ref={wrapRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={styles.pickerTrigger}
        aria-haspopup={tree ? "tree" : "listbox"}
        aria-expanded={open}
        aria-label={`${label}: ${selected?.name ?? "not chosen"}`}
        data-invalid={invalid || undefined}
        data-empty={!selected || undefined}
        data-required-unselected={(required && !selected) || undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            openList();
          }
        }}
      >
        <span>
          {selected ? selected.name : "Choose ingredient"}
          {selectedUnit && ` (${selectedUnit})`}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.pickerPopover}>
          <div className={styles.pickerSearch}>
            <Search size={15} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-label={`Search ${label.toLowerCase()}`}
              aria-expanded="true"
              aria-controls={listId}
              aria-haspopup={tree ? "tree" : "listbox"}
              aria-activedescendant={
                activeRow ? `${listId}-${activeRow.id}` : undefined
              }
              placeholder="Search ingredients"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((i) =>
                    Math.min(i + 1, Math.max(matches.length - 1, 0)),
                  );
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  activate(activeRow);
                } else if (event.key === "ArrowRight" && activeRow?.children) {
                  event.preventDefault();
                  if (activeRow.id !== expandedId) toggleGroup(activeRow, true);
                  else setActive(activeIndex + 1);
                } else if (event.key === "ArrowLeft" && activeRow) {
                  const parent = activeRow.parentId
                    ? matches.find(({ id }) => id === activeRow.parentId)
                    : activeRow;
                  if (parent && parent.id === expandedId) {
                    event.preventDefault();
                    toggleGroup(parent, false);
                  }
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setOpen(false);
                  buttonRef.current?.focus();
                }
              }}
            />
          </div>
          <ul
            id={listId}
            className={styles.pickerOptions}
            role={tree ? "tree" : "listbox"}
            aria-label={label}
          >
            {matches.length === 0 ? (
              <li className={styles.pickerEmpty} role="presentation">
                No matching ingredients
              </li>
            ) : (
              groups
                .filter((group) => group.rows.length > 0)
                .map((group) =>
                  group.label ? (
                    <li key={group.label} role="presentation">
                      <span
                        className={styles.pickerGroupLabel}
                        aria-hidden="true"
                      >
                        {group.label}
                      </span>
                      <ul
                        className={styles.pickerGroup}
                        role="group"
                        aria-label={group.label}
                      >
                        {group.rows.map(renderRow)}
                      </ul>
                    </li>
                  ) : (
                    group.rows.map(renderRow)
                  ),
                )
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
