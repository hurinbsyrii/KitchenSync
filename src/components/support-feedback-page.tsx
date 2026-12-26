"use client";

import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import "./support-feedback.css";

type Ticket = {
  id: string;
  category: string;
  message: string;
  status: "open" | "progress" | "resolved";
  admin_reply: string;
  created_at: string;
};

function formatTime(iso: string) {
  return new Date(iso).toLocaleString("en-MY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SupportFeedbackPage() {
  const [category, setCategory] = useState<
    "Support" | "Bug" | "Performance" | "Feature"
  >("Support");
  const [message, setMessage] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/feedback", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as {
          ready?: boolean;
          tickets?: Ticket[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Could not load feedback.");
        if (!active) return;
        setReady(data.ready !== false);
        setTickets(data.tickets ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setNotice(
          err instanceof Error ? err.message : "Could not load feedback.",
        );
        setIsError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim() || busy) return;
    setBusy(true);
    setNotice("");
    setIsError(false);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, message: message.trim() }),
      });
      const data = (await res.json()) as {
        ticket?: Ticket;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not send feedback.");
      if (data.ticket) {
        setTickets((prev) => [data.ticket!, ...prev]);
      }
      setMessage("");
      setReady(true);
      setNotice("Feedback sent to KitchenSync Admin.");
      setIsError(false);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Could not send feedback.",
      );
      setIsError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="employee-workspace">
      <WorkspaceSidebar active="support" />
      <div className="employee-body">
        <header className="employee-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">Support & feedback</h1>
            <p className="workspace-topbar-subtitle">
              Send feedback or report an issue directly to the KitchenSync
              admin.
            </p>
          </div>
        </header>

        <main className="employee-main">
          <div className="support-grid">
            <section className="support-card">
              <h2>Send feedback</h2>
              <p className="support-card-sub">
                Your message goes straight to the System Admin support inbox.
              </p>

              <form className="support-form" onSubmit={handleSubmit}>
                <label className="support-field">
                  Category
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(
                        e.target.value as
                          | "Support"
                          | "Bug"
                          | "Performance"
                          | "Feature",
                      )
                    }
                  >
                    <option value="Support">Support</option>
                    <option value="Bug">Bug</option>
                    <option value="Performance">Performance</option>
                    <option value="Feature">Feature</option>
                  </select>
                </label>

                <label className="support-field">
                  Message
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Describe your feedback or issue..."
                    maxLength={2000}
                    required
                  />
                </label>

                {notice && (
                  <p
                    role={isError ? "alert" : "status"}
                    className={`support-notice${isError ? " is-error" : ""}`}
                  >
                    {notice}
                  </p>
                )}

                <button
                  type="submit"
                  className="support-submit"
                  disabled={busy}
                >
                  <Send size={15} aria-hidden="true" />
                  {busy ? "Sending…" : "Send feedback"}
                </button>
              </form>
            </section>

            <section className="support-card">
              <h2>Your tickets</h2>
              <p className="support-card-sub">
                Track status updates and replies from the KitchenSync admin.
              </p>

              {loading ? (
                <p className="support-empty">Loading tickets…</p>
              ) : !ready ? (
                <p className="support-empty">
                  Apply{" "}
                  <code>
                    supabase/migrations/202612260001_support_feedback.sql
                  </code>{" "}
                  in Supabase to enable feedback tickets.
                </p>
              ) : tickets.length === 0 ? (
                <p className="support-empty">No feedback submitted yet.</p>
              ) : (
                <div className="support-list">
                  {tickets.map((t) => (
                    <article key={t.id} className="support-ticket">
                      <div className="support-ticket-top">
                        <strong>{t.category}</strong>
                        <span className={`support-status ${t.status}`}>
                          {t.status === "progress" ? "In progress" : t.status}
                        </span>
                      </div>
                      <p className="support-ticket-msg">{t.message}</p>
                      <span className="support-ticket-time">
                        {formatTime(t.created_at)}
                      </span>
                      {t.admin_reply && (
                        <div className="support-reply">
                          <strong>Admin reply</strong>
                          {t.admin_reply}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
