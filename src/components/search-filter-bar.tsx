"use client";

import Image from "next/image";
import {
  Check,
  ChevronDown,
  Clock,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import styles from "./search-filter-bar.module.css";

const searchLimit = 6;

export type SearchSuggestion = {
  key?: string;
  name: string;
  category?: string | null;
  image?: string | null;
  value?: string;
};

export function SearchFilterBar({
  value: search,
  onChange,
  label,
  placeholder,
  suggestions: matches,
  historyKey,
  matchLabel = "Matches",
  emptyLabel = "No matches",
  activeFilterCount = 0,
  onClearFilters,
  onSubmit,
  className,
  inputRef,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  suggestions: readonly SearchSuggestion[];
  historyKey: string;
  matchLabel?: string;
  emptyLabel?: string;
  activeFilterCount?: number;
  onClearFilters?: () => void;
  onSubmit?: (value: string) => void;
  className?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  children?: ReactNode;
}) {
  const localInput = useRef<HTMLInputElement>(null);
  const searchInput = inputRef ?? localInput;
  const searchArea = useRef<HTMLDivElement>(null);
  const filterButton = useRef<HTMLButtonElement>(null);
  const filterPanelId = useId();
  const suggestionListId = useId();
  const [searchPanel, setSearchPanel] = useState<"suggestions" | "filters">(
    "suggestions",
  );
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const searchViews = useRef<HTMLDivElement>(null);
  const previousSearchPanel = useRef({
    view: searchPanel,
    open: searchPanelOpen,
  });
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [closingSuggestions, setClosingSuggestions] = useState<{
    query: string;
    items: readonly SearchSuggestion[];
  } | null>(null);
  const filtersOpen = searchPanelOpen && searchPanel === "filters";
  const suggestionsOpen = searchPanelOpen && searchPanel === "suggestions";
  useEffect(() => {
    if (!searchPanelOpen) return;
    function closeOutside(event: PointerEvent) {
      if (!searchArea.current?.contains(event.target as Node)) {
        setSearchPanelOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [searchPanelOpen]);

  useLayoutEffect(() => {
    const area = searchArea.current;
    if (!filtersOpen || !area) return;
    const viewport = window.visualViewport;

    function fitFilters() {
      if (!area) return;
      const viewportBottom = viewport
        ? viewport.offsetTop + viewport.height
        : window.innerHeight;
      const available = Math.max(
        144,
        viewportBottom - area.getBoundingClientRect().bottom - 12,
      );
      area.style.setProperty(
        "--search-filter-space",
        `${Math.floor(available)}px`,
      );
    }

    fitFilters();
    window.addEventListener("resize", fitFilters);
    window.addEventListener("scroll", fitFilters, {
      capture: true,
      passive: true,
    });
    viewport?.addEventListener("resize", fitFilters);
    viewport?.addEventListener("scroll", fitFilters);
    return () => {
      window.removeEventListener("resize", fitFilters);
      window.removeEventListener("scroll", fitFilters, true);
      viewport?.removeEventListener("resize", fitFilters);
      viewport?.removeEventListener("scroll", fitFilters);
    };
  }, [filtersOpen]);

  useLayoutEffect(() => {
    const previous = previousSearchPanel.current;
    previousSearchPanel.current = { view: searchPanel, open: searchPanelOpen };
    const views = searchViews.current;
    if (!views || previous.view === searchPanel) return;

    const outgoing = views.querySelector(
      `[data-search-view="${previous.view}"]`,
    );
    const incoming = views.querySelector(`[data-search-view="${searchPanel}"]`);
    if (!outgoing || !incoming) return;

    const startHeight = (
      views.getAnimations().length ? views : outgoing
    ).getBoundingClientRect().height;
    for (const element of [views, outgoing, incoming]) {
      element.getAnimations().forEach((animation) => animation.cancel());
    }

    if (
      !previous.open ||
      !searchPanelOpen ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    const endHeight = incoming.getBoundingClientRect().height;
    views.animate(
      { height: [`${startHeight}px`, `${endHeight}px`] },
      {
        duration: 220,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
    );
    outgoing.animate(
      { opacity: [1, 0], visibility: ["visible", "visible"] },
      {
        duration: 140,
        easing: "ease-out",
      },
    );
    incoming.animate(
      { opacity: [0, 1], transform: ["translateY(4px)", "translateY(0)"] },
      {
        duration: 180,
        easing: "ease-out",
      },
    );
  }, [searchPanel, searchPanelOpen]);

  const query = search.trim().toLowerCase();
  const suggestions: readonly SearchSuggestion[] = query
    ? matches.slice(0, searchLimit)
    : recentSearches.map((name) => ({ name }));
  const activeSuggestion = suggestions[suggestionIndex];
  const panelSuggestions = closingSuggestions?.items ?? suggestions;
  const panelQuery = closingSuggestions?.query ?? query;
  const SuggestionIcon = panelQuery ? Search : Clock;

  function openSuggestions() {
    if (suggestionsOpen) return;
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(historyKey) ?? "[]",
      );
      if (Array.isArray(stored)) {
        setRecentSearches(
          stored
            .filter(
              (name): name is string =>
                typeof name === "string" && name.trim() !== "",
            )
            .slice(0, searchLimit),
        );
      }
    } catch {
      // Search still works when storage is unavailable.
    }
    setSuggestionIndex(-1);
    setClosingSuggestions(null);
    setSearchPanel("suggestions");
    setSearchPanelOpen(true);
  }

  function submitSearch(value: string) {
    const term = value.trim();
    if (term) {
      const next = [
        term,
        ...recentSearches.filter(
          (name) => name.toLowerCase() !== term.toLowerCase(),
        ),
      ].slice(0, searchLimit);
      setRecentSearches(next);
      try {
        localStorage.setItem(historyKey, JSON.stringify(next));
      } catch {
        // Keep the recent searches available for the current visit.
      }
    }
    if (suggestionsOpen && term !== search) {
      setClosingSuggestions({ query, items: suggestions });
    }
    onChange(term);
    onSubmit?.(term);
    setSearchPanelOpen(false);
  }

  function closeFilters() {
    setSearchPanelOpen(false);
    filterButton.current?.focus();
  }

  return (
    <div
      className={[styles.menuSearch, className].filter(Boolean).join(" ")}
      data-expanded={searchPanelOpen || undefined}
      ref={searchArea}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setSearchPanelOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && filtersOpen && !event.defaultPrevented) {
          event.preventDefault();
          closeFilters();
        }
      }}
    >
      <div className={styles.menuSearchBar}>
        <Search size={17} aria-hidden="true" className={styles.searchIcon} />
        <input
          ref={searchInput}
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={suggestionsOpen}
          aria-controls={suggestionsOpen ? suggestionListId : undefined}
          aria-activedescendant={
            suggestionsOpen && activeSuggestion
              ? `${suggestionListId}-${suggestionIndex}`
              : undefined
          }
          autoComplete="off"
          value={search}
          onFocus={openSuggestions}
          onClick={openSuggestions}
          onChange={(event) => {
            onChange(event.target.value);
            openSuggestions();
            setSuggestionIndex(-1);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              openSuggestions();
              const step = event.key === "ArrowDown" ? 1 : -1;
              const next =
                suggestionsOpen && activeSuggestion
                  ? Math.min(
                      suggestions.length - 1,
                      Math.max(0, suggestionIndex + step),
                    )
                  : step === 1
                    ? 0
                    : suggestions.length - 1;
              setSuggestionIndex(next);
              document
                .getElementById(`${suggestionListId}-${next}`)
                ?.scrollIntoView({ block: "nearest" });
            }
            if (event.key === "Enter") {
              event.preventDefault();
              submitSearch(
                suggestionsOpen && activeSuggestion
                  ? (activeSuggestion.value ?? activeSuggestion.name)
                  : search,
              );
            }
            if (event.key === "Escape" && suggestionsOpen) {
              event.preventDefault();
              setSearchPanelOpen(false);
            }
          }}
          placeholder={placeholder}
          type="search"
        />
        {search && (
          <button
            type="button"
            className={styles.clearSearch}
            aria-label="Clear search"
            onClick={() => {
              onChange("");
              setSuggestionIndex(-1);
              searchInput.current?.focus();
              openSuggestions();
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
        {children && (
          <button
            ref={filterButton}
            type="button"
            className={styles.menuFilterButton}
            aria-label={
              activeFilterCount
                ? `Filters, ${activeFilterCount} active`
                : "Filters"
            }
            aria-expanded={filtersOpen}
            aria-controls={filtersOpen ? filterPanelId : undefined}
            data-active={activeFilterCount > 0 || undefined}
            onClick={(event) => {
              event.currentTarget.focus();
              setSearchPanel("filters");
              setSearchPanelOpen(!filtersOpen);
            }}
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            {activeFilterCount > 0 && (
              <span aria-hidden="true">{activeFilterCount}</span>
            )}
          </button>
        )}
      </div>
      <div
        className={styles.searchPanel}
        inert={!searchPanelOpen}
        aria-hidden={!searchPanelOpen}
      >
        <div className={styles.searchPanelContent}>
          <div className={styles.searchPanelViews} ref={searchViews}>
            <div
              className={styles.searchSuggestions}
              data-search-view="suggestions"
              inert={searchPanel !== "suggestions"}
              aria-hidden={searchPanel !== "suggestions"}
            >
              <div
                className={styles.suggestionHeading}
                id={`${suggestionListId}-label`}
              >
                {panelQuery ? matchLabel : "Recent searches"}
              </div>
              <ul
                id={suggestionListId}
                role="listbox"
                aria-labelledby={`${suggestionListId}-label`}
              >
                {panelSuggestions.map(
                  ({ key, name, category, image, value }, index) => (
                    <li
                      key={key ?? name}
                      id={`${suggestionListId}-${index}`}
                      role="option"
                      aria-selected={index === suggestionIndex}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => submitSearch(value ?? name)}
                    >
                      {image ? (
                        <Image
                          className={styles.suggestionPhoto}
                          src={image}
                          width={40}
                          height={40}
                          alt=""
                        />
                      ) : (
                        <SuggestionIcon
                          className={styles.suggestionHistoryIcon}
                          size={15}
                          aria-hidden="true"
                        />
                      )}
                      <span>{name}</span>
                      {category && <small>{category}</small>}
                    </li>
                  ),
                )}
              </ul>
              {panelSuggestions.length === 0 && (
                <p className={styles.suggestionEmpty}>
                  {panelQuery ? emptyLabel : "No recent searches yet"}
                </p>
              )}
            </div>
            <div
              id={filterPanelId}
              className={styles.searchFilters}
              data-search-view="filters"
              inert={searchPanel !== "filters"}
              aria-hidden={searchPanel !== "filters"}
              role="group"
              aria-labelledby={`${filterPanelId}-title`}
            >
              <div className={styles.filterPanelHeader}>
                <strong id={`${filterPanelId}-title`}>Filters</strong>
                {activeFilterCount > 0 && onClearFilters && (
                  <button
                    type="button"
                    className={styles.filterReset}
                    onClick={() => {
                      filterButton.current?.focus();
                      onClearFilters();
                    }}
                  >
                    Clear all
                  </button>
                )}
              </div>
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SearchFilterChoice<Value extends string>({
  label,
  value,
  defaultValue,
  onChange,
  options,
  hideLabel = false,
  disabled = false,
  floating = false,
}: {
  label: string;
  value: Value;
  defaultValue?: Value;
  onChange: (value: Value) => void;
  options: readonly (readonly [value: Value, label: string])[];
  hideLabel?: boolean;
  disabled?: boolean;
  floating?: boolean;
}) {
  const id = useId();
  const listId = `${id}-options`;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [cursor, setActiveIndex] = useState<number | null>(null);
  const activeIndex =
    cursor === null ? null : Math.min(cursor, options.length - 1);
  const open = activeIndex !== null && !disabled;
  const selectedIndex = Math.max(
    0,
    options.findIndex(([key]) => key === value),
  );

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setActiveIndex(null);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  useLayoutEffect(() => {
    const button = trigger.current;
    const popup = list.current;
    if (!open || !floating || !button || !popup) return;
    const viewport = window.visualViewport;

    const positionList = () => {
      const bounds = button.getBoundingClientRect();
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom =
        viewportTop + (viewport?.height ?? window.innerHeight);
      const below = Math.max(0, viewportBottom - bounds.bottom - 12);
      const above = Math.max(0, bounds.top - viewportTop - 12);

      popup.style.left = `${bounds.left}px`;
      popup.style.width = `${bounds.width}px`;
      const placeBelow = popup.scrollHeight + 2 <= below || below >= above;
      popup.style.maxHeight = `${placeBelow ? below : above}px`;
      const top = placeBelow
        ? bounds.bottom + 5
        : bounds.top - 5 - popup.offsetHeight;
      popup.style.top = `${top}px`;
    };

    popup.showPopover();
    positionList();
    popup
      .querySelector("[data-highlighted]")
      ?.scrollIntoView({ block: "nearest" });
    window.addEventListener("resize", positionList);
    window.addEventListener("scroll", positionList, {
      capture: true,
      passive: true,
    });
    viewport?.addEventListener("resize", positionList);
    viewport?.addEventListener("scroll", positionList);

    return () => {
      if (popup.matches(":popover-open")) popup.hidePopover();
      window.removeEventListener("resize", positionList);
      window.removeEventListener("scroll", positionList, true);
      viewport?.removeEventListener("resize", positionList);
      viewport?.removeEventListener("scroll", positionList);
    };
  }, [open, floating]);

  function moveHighlight(index: number) {
    setActiveIndex(index);
    if (floating) {
      list.current?.children[index]?.scrollIntoView({ block: "nearest" });
    }
  }

  function choose(index: number) {
    setActiveIndex(null);
    onChange(options[index][0]);
  }

  return (
    <div className={styles.filterField} ref={root}>
      <label className={hideLabel ? "sr-only" : undefined} htmlFor={id}>
        {label}
      </label>
      <div className={styles.filterControl}>
        <button
          ref={trigger}
          id={id}
          type="button"
          role="combobox"
          className={styles.filterTrigger}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
          data-active={
            (defaultValue !== undefined && value !== defaultValue) || undefined
          }
          disabled={disabled}
          onBlur={() => setActiveIndex(null)}
          onClick={() => setActiveIndex(open ? null : selectedIndex)}
          onKeyDown={(event) => {
            switch (event.key) {
              case "ArrowDown":
              case "ArrowUp": {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                moveHighlight(
                  activeIndex === null
                    ? selectedIndex
                    : Math.max(
                        0,
                        Math.min(activeIndex + step, options.length - 1),
                      ),
                );
                break;
              }
              case "Home":
              case "End":
                event.preventDefault();
                moveHighlight(event.key === "Home" ? 0 : options.length - 1);
                break;
              case "Enter":
              case " ":
                if (activeIndex === null) break;
                event.preventDefault();
                choose(activeIndex);
                break;
              case "Escape":
                if (!open) break;
                event.preventDefault();
                setActiveIndex(null);
                break;
            }
          }}
        >
          <span>{options[selectedIndex][1]}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        {open && (
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={label}
            className={styles.filterOptions}
            popover={floating ? "manual" : undefined}
          >
            {options.map(([key, text], index) => (
              <li
                key={key}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={key === value}
                data-highlighted={index === activeIndex || undefined}
                onPointerMove={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
              >
                <span>{text}</span>
                {key === value && <Check size={15} aria-hidden="true" />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
