"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Search } from "@carbon/icons-react";
import { navForRole } from "./workspace-nav";
import "./workspace-search.css";

const subscribeToNothing = () => () => {};

/**
 * Jump-to-page search for the workspace top bar. Filters the workspace
 * pages this role can open; ⌘K / Ctrl+K focuses it from anywhere.
 */
export default function WorkspaceSearch({ role }: { role?: string | null }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const shortcut = useSyncExternalStore(
    subscribeToNothing,
    () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K"),
    () => "⌘K",
  );

  const pages = useMemo(
    () =>
      navForRole(role).flatMap((group) =>
        group.items.map((item) => ({ ...item, group: group.label })),
      ),
    [role],
  );
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return pages;
    return pages.filter((page) =>
      `${page.label} ${page.group}`.toLowerCase().includes(needle),
    );
  }, [pages, query]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function go(href: string) {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
    router.push(href);
  }

  const showList = open && matches.length > 0;
  const current = Math.min(activeIndex, matches.length - 1);

  return (
    <div className="workspace-search" ref={wrapRef}>
      <Search size={16} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label="Search workspace pages"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${current}` : undefined}
        placeholder="Search pages…"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActiveIndex(
              (index) => (index + 1) % Math.max(matches.length, 1),
            );
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex(
              (index) =>
                (index - 1 + matches.length) % Math.max(matches.length, 1),
            );
          } else if (event.key === "Enter" && showList) {
            event.preventDefault();
            go(matches[current].href);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      <kbd aria-hidden="true">{shortcut}</kbd>
      {showList && (
        <ul className="workspace-search-list" id={listId} role="listbox">
          {matches.map(({ href, label, group, icon: Icon }, index) => (
            <li
              key={href}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === current}
              onPointerEnter={() => setActiveIndex(index)}
              onPointerDown={(event) => {
                event.preventDefault();
                go(href);
              }}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
              <small>{group}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
