"use client";

import Image from "next/image";
import Link from "next/link";
import {
  BadgeCheck,
  ChevronDown,
  Mail,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/backend/client";
import type { Workspace } from "@/lib/backend/types";
import EditEmployeeDialog from "./edit-employee-dialog";
import styles from "./team-directory.module.css";

const filters = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
] as const;

export default function TeamDirectory({
  members,
  currentUserId,
  busy,
  onAccessChange,
  onNameChange,
}: {
  members: Workspace["employees"];
  currentUserId?: string;
  busy: boolean;
  onAccessChange: (id: string, active: boolean) => void;
  onNameChange: (id: string, name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] =
    useState<(typeof filters)[number]["value"]>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!filterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!filterWrapRef.current?.contains(event.target as Node)) {
        setFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setFilterOpen(false);
        filterTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filterOpen]);
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const [editing, setEditing] = useState<Workspace["employees"][number] | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let mounted = true;
    void api<Record<string, string>>("employees/photos")
      .then((pictures) => {
        if (mounted) setPhotos((current) => ({ ...pictures, ...current }));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);
  const search = query.trim().toLowerCase();
  const visibleMembers = members.filter(
    (member) =>
      (status === "all" || member.active === (status === "active")) &&
      `${member.name} ${member.email} ${member.role}`
        .toLowerCase()
        .includes(search),
  );

  return (
    <section className={styles.directory} aria-labelledby="team-heading">
      <header className={styles.header}>
        <div className={styles.heading}>
          <div>
            <h1 id="team-heading">Team</h1>
            <p>Manage employee accounts and workspace access.</p>
          </div>
          <Link className={styles.add} href="/employees/new">
            <Plus size={17} aria-hidden="true" /> Add employee
          </Link>
        </div>
        <div className={styles.filters}>
          <label className={styles.search}>
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search team"
              placeholder="Search team"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className={styles.statusDropdown} ref={filterWrapRef}>
            <button
              ref={filterTriggerRef}
              type="button"
              className={styles.statusTrigger}
              aria-expanded={filterOpen}
              aria-controls="team-status-filter-stack"
              aria-label={status !== "all" ? "Filters (1 active)" : "Filters"}
              onClick={() => setFilterOpen((open) => !open)}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>
                {status === "all"
                  ? "Filters"
                  : (filters.find((item) => item.value === status)?.label ??
                    "Filters")}
              </span>
              {status !== "all" && (
                <span className={styles.statusActiveBadge}>1</span>
              )}
              <ChevronDown
                size={15}
                className={styles.statusChevron}
                aria-hidden="true"
              />
            </button>
            {filterOpen && (
              <div
                id="team-status-filter-stack"
                className={styles.statusStack}
                role="region"
                aria-label="Filter team members"
              >
                <div className={styles.statusCard}>
                  <p className={styles.statusCardTitle}>Access status</p>
                  <div
                    className={styles.statusFilters}
                    role="group"
                    aria-label="Filter by access status"
                  >
                    {filters.map(({ label, value }) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={status === value}
                        onClick={() => setStatus(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {status !== "all" && (
                  <div
                    className={`${styles.statusCard} ${styles.statusCardFooter}`}
                  >
                    <span>1 filter active</span>
                    <button
                      type="button"
                      className={styles.statusReset}
                      onClick={() => setStatus("all")}
                    >
                      Reset
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      <p className="sr-only" role="status">
        {notice}
      </p>

      {visibleMembers.length ? (
        <ul className={styles.cards} aria-label="Team members">
          {visibleMembers.map((member) => {
            const name = member.name?.trim() || member.email || "Team member";
            const initials = name
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0])
              .join("")
              .toUpperCase();
            const role = member.role === "owner" ? "Owner" : "Employee";
            const canEdit =
              member.role === "employee" || member.id === currentUserId;
            const picture = photos[member.id];
            return (
              <li className={styles.card} key={member.id}>
                <div className={styles.portrait} aria-hidden="true">
                  {picture ? (
                    <Image src={picture} fill alt="" unoptimized />
                  ) : (
                    <div className={styles.initials}>{initials}</div>
                  )}
                </div>
                <div className={styles.cardContent}>
                  <h2>
                    <span>{name}</span>
                    {member.active && (
                      <BadgeCheck
                        className={styles.activeBadge}
                        size={20}
                        aria-hidden="true"
                      />
                    )}
                  </h2>
                  <div className={styles.metadata}>
                    <span>{role}</span>
                    <span className={styles.status} data-active={member.active}>
                      {member.active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <div className={styles.email}>
                    <Mail size={15} aria-hidden="true" />
                    <span>{member.email || "Email unavailable"}</span>
                  </div>
                  {canEdit && (
                    <div className={styles.cardActions}>
                      {member.role === "employee" && (
                        <button
                          className={styles.accessAction}
                          type="button"
                          data-deactivate={member.active}
                          disabled={busy}
                          aria-label={`${member.active ? "Deactivate" : "Reactivate"} ${name}`}
                          onClick={() =>
                            onAccessChange(member.id, !member.active)
                          }
                        >
                          {member.active ? "Deactivate" : "Reactivate"}
                        </button>
                      )}
                      <button
                        className={styles.edit}
                        type="button"
                        aria-label={`Edit ${name}`}
                        disabled={busy}
                        onClick={() => {
                          setNotice("");
                          setEditing(member);
                        }}
                      >
                        Edit <Pencil size={14} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.empty} role="status">
          <Users size={24} aria-hidden="true" />
          <h2>
            {members.length ? "No matching team members" : "Your team is empty"}
          </h2>
          <p>
            {members.length
              ? "Try a different name, email address, or status."
              : "Add an employee to get started."}
          </p>
        </div>
      )}
      {editing && (
        <EditEmployeeDialog
          employee={editing}
          onClose={() => setEditing(null)}
          onSaved={(details) => {
            onNameChange(editing.id, details.fullName);
            setPhotos((current) => ({
              ...current,
              [editing.id]: details.profilePicture,
            }));
            setNotice(`Saved details for ${details.fullName}.`);
          }}
        />
      )}
    </section>
  );
}
