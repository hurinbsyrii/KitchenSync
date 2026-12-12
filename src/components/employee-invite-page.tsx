"use client";
import { useState, type FormEvent } from "react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import Link from "next/link";
export default function EmployeeAccountPage() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [invite, setInvite] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    setInvite("");
    try {
      const result = await api<{ url: string; message: string }>("employees", {
        fullName: String(form.get("fullName")),
        email: String(form.get("email")),
        phone: String(form.get("phone")),
      });
      setInvite(result.url);
      setMessage(result.message);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not create invitation.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="employee-workspace">
      <WorkspaceSidebar active="team" />
      <div className="employee-body">
        <header className="employee-topbar">
          <h1 className="workspace-topbar-title">Team</h1>
        </header>
        <main className="employee-main">
          <h1>Invite an employee</h1>
          <p>
            The employee verifies their email and chooses their own password.
            Their role and company are assigned securely when they accept.
          </p>
          <form className="employee-form-card" onSubmit={submit}>
            <div className="employee-form-content">
              <div className="employee-field">
                <label htmlFor="employee-name">Full name</label>
                <div className="employee-input">
                  <input
                    id="employee-name"
                    name="fullName"
                    required
                    maxLength={120}
                  />
                </div>
              </div>
              <div className="employee-field">
                <label htmlFor="employee-email">Email address</label>
                <div className="employee-input">
                  <input
                    id="employee-email"
                    name="email"
                    type="email"
                    required
                    maxLength={254}
                  />
                </div>
              </div>
              <div className="employee-field">
                <label htmlFor="employee-phone">Phone number</label>
                <div className="employee-input">
                  <input
                    id="employee-phone"
                    name="phone"
                    type="tel"
                    maxLength={30}
                  />
                </div>
              </div>
              <p>
                Role: <strong>Employee</strong>
              </p>
              <button className="employee-primary-button" disabled={busy}>
                {busy ? "Creating invitation…" : "Create invitation link"}
              </button>
              <p role="status">{message}</p>
              {invite && (
                <label>
                  Invitation link
                  <input
                    style={{ width: "100%", padding: 12 }}
                    readOnly
                    value={invite}
                    onFocus={(event) => event.target.select()}
                  />
                </label>
              )}
            </div>
          </form>
          <p>
            <Link href="/dashboard?tab=team">Back to Team</Link>
          </p>
        </main>
      </div>
    </div>
  );
}
