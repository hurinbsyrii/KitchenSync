"use client";
import { useState } from "react";
import { api } from "@/lib/backend/client";
import Link from "next/link";
export default function Onboarding() {
  const [message, setMessage] = useState(
    "Verify your email, then finish setting up your workspace.",
  );
  const [busy, setBusy] = useState(false);
  return (
    <main style={{ maxWidth: 520, margin: "10vh auto", padding: 24 }}>
      <h1>Finish account setup</h1>
      <p role="status">{message}</p>
      <button
        disabled={busy}
        className="create-button"
        onClick={async () => {
          setBusy(true);
          try {
            const data = await api<{ redirect: string }>("auth/onboard", {});
            window.location.assign(data.redirect);
          } catch (error) {
            setMessage(
              error instanceof Error ? error.message : "Setup failed.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Setting up…" : "Finish setup"}
      </button>
      <p>
        <Link href="/login">Back to sign in</Link>
      </p>
    </main>
  );
}
