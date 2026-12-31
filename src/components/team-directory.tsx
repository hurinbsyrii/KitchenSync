"use client";

import {
  SearchFilterBar,
  SearchFilterChoice,
} from "@/components/search-filter-bar";

import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, Mail, Pencil, Plus, Users, X } from "lucide-react";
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

const DEACTIVATE_REASONS = [
  "Resigned",
  "End of contract",
  "Temporary leave",
  "Policy issue",
] as const;

type DeactivationInfo = {
  reason: string;
  deactivatedAt: string | null;
};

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
  onAccessChange: (id: string, active: boolean, reason?: string) => void;
  onNameChange: (id: string, name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] =
    useState<(typeof filters)[number]["value"]>("all");

  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const [reasons, setReasons] = useState<Record<string, DeactivationInfo>>({});
  const [deactivating, setDeactivating] = useState<
    Workspace["employees"][number] | null
  >(null);
  const [reasonDraft, setReasonDraft] = useState("");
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
    void api<Record<string, DeactivationInfo>>("employees/deactivation-reasons")
      .then((saved) => {
        if (mounted) setReasons((current) => ({ ...saved, ...current }));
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
                  {!member.active && reasons[member.id]?.reason && (
                    <div className={styles.reasonNote}>
                      <strong>Deactivation reason</strong>
                      {reasons[member.id].reason}
                    </div>
                  )}
                  {canEdit && (
                    <div className={styles.cardActions}>
                      {member.role === "employee" && (
                        <button
                          className={styles.accessAction}
                          type="button"
                          data-deactivate={member.active}
                          disabled={busy}
                          aria-label={`${member.active ? "Deactivate" : "Reactivate"} ${name}`}
                          onClick={() => {
                            if (member.active) {
                              setReasonDraft("");
                              setDeactivating(member);
                            } else {
                              setReasons((current) => {
                                const next = { ...current };
                                delete next[member.id];
                                return next;
                              });
                              onAccessChange(member.id, true);
                            }
                          }}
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
      {deactivating && (
        <div
          className={styles.reasonBackdrop}
          onClick={() => setDeactivating(null)}
        >
          <div
            className={styles.editDialog}
            role="dialog"
            aria-modal="true"
            aria-label={`Deactivate ${deactivating.name || deactivating.email}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.editHeading}>
              <div>
                <h2>Deactivate employee</h2>
                <p>{deactivating.name || deactivating.email}</p>
              </div>
              <button
                type="button"
                className={styles.reasonClose}
                aria-label="Close"
                onClick={() => setDeactivating(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className={styles.reasonPresets}>
              {DEACTIVATE_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={styles.reasonPreset}
                  aria-pressed={reasonDraft === preset}
                  onClick={() => setReasonDraft(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>

            <label className={styles.reasonField}>
              Reason (optional)
              <textarea
                value={reasonDraft}
                onChange={(e) => setReasonDraft(e.target.value)}
                placeholder="Write why this account is being deactivated..."
                maxLength={500}
              />
            </label>

            <div className={styles.reasonActions}>
              <button
                type="button"
                className={styles.reasonCancel}
                onClick={() => setDeactivating(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.reasonConfirm}
                disabled={busy}
                onClick={() => {
                  const trimmed = reasonDraft.trim();
                  if (trimmed) {
                    setReasons((current) => ({
                      ...current,
                      [deactivating.id]: {
                        reason: trimmed,
                        deactivatedAt: new Date().toISOString(),
                      },
                    }));
                  }
                  onAccessChange(deactivating.id, false, trimmed);
                  setNotice(
                    `Deactivated ${deactivating.name || deactivating.email}.`,
                  );
                  setDeactivating(null);
                  setReasonDraft("");
                }}
              >
                Deactivate
              </button>
            </div>
          </div>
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
