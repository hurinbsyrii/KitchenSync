import type { Metadata } from "next";
import Link from "next/link";
import { X } from "lucide-react";
import { ResetPasswordForm } from "@/components/reset-password-form";
import styles from "../login/login.module.css";

export const metadata: Metadata = {
  title: "Reset password | KitchenSync",
  referrer: "no-referrer",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; code?: string }>;
}) {
  const { token_hash: tokenHash, code } = await searchParams;
  const credential =
    typeof tokenHash === "string" &&
    tokenHash.length > 0 &&
    tokenHash.length <= 512
      ? { tokenHash }
      : typeof code === "string" && code.length > 0 && code.length <= 512
        ? { code }
        : null;

  return (
    <main className={styles.scene}>
      <section
        className={`account-dialog signin-glass ${styles.card}`}
        aria-labelledby="reset-password-heading"
      >
        <Link
          className="dialog-close"
          href="/login"
          aria-label="Back to sign in"
        >
          <X size={20} aria-hidden="true" />
        </Link>
        <ResetPasswordForm credential={credential} />
      </section>
    </main>
  );
}
