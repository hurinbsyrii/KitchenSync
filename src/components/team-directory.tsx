"use client";

import {
  SearchFilterBar,
  SearchFilterChoice,
} from "@/components/search-filter-bar";

import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, Mail, Pencil, Plus, Users } from "lucide-react";
import { useEffect, useState } from "react";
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
    <section className={styles.directory} aria-label="Team">
      <header className={styles.header}>
        <div className={styles.heading}>
          <div />
          <Link className={styles.add} href="/employees/new">
            <Plus size={17} aria-hidden="true" /> Add employee
          </Link>
        </div>
        <div className={styles.filters}>
          <SearchFilterBar
            label="Search team"
            placeholder="Search team"
            value={query}
            onChange={setQuery}
            historyKey={"ks-team-searches"}
            suggestions={visibleMembers
              .map((member) => ({
                key: member.id,
                name: member.name?.trim() || member.email,
                category: member.role,
              }))
              .filter((member) => member.name)}
            matchLabel="Matching team members"
            activeFilterCount={Number(status !== "all")}
            onClearFilters={() => setStatus("all")}
          >
            <SearchFilterChoice
              floating
              label="Access status"
              value={status}
              defaultValue="all"
              onChange={setStatus}
              options={filters.map(({ value, label }) => [value, label])}
            />
          </SearchFilterBar>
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
