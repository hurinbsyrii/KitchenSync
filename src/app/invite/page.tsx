"use client";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/backend/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
export default function InvitePage() {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const token = new URL(window.location.href).searchParams.get("token");
      const data = await api<{ signedIn: boolean; message: string }>(
        existing ? "auth/accept-invite" : "auth/invite",
        {
          token,
          email: String(form.get("email")),
          password: String(form.get("password")),
        },
      );
      setMessage(data.message);
      if (data.signedIn) {
        router.replace("/dashboard");
        router.refresh();
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not accept invitation.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main style={{ maxWidth: 480, margin: "8vh auto", padding: 28 }}>
      <h1>Join your kitchen</h1>
      <p>
        Use the email address your owner invited. Choose your own password, then
        verify your email.
      </p>
      <form className="signin-form" onSubmit={submit}>
        <label>
          Email
          <input name="email" type="email" required autoComplete="email" />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            required
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={existing}
            onChange={(event) => setExisting(event.target.checked)}
          />
          I already have an account; use my existing password
        </label>
        <button className="create-button" disabled={busy}>
          {busy ? "Accepting…" : "Accept invitation"}
        </button>
        <p role="status">{message}</p>
      </form>
      <Link href="/login">Already registered? Sign in.</Link>
    </main>
  );
}
