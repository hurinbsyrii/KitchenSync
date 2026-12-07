import Link from "next/link";
import { X } from "lucide-react";
import { SignInContent } from "@/components/sign-in-dialog";
import { redirectSignedIn } from "@/lib/backend/server";
import styles from "./login.module.css";

export default async function LoginPage() {
  await redirectSignedIn();
  return (
    <main className={styles.scene}>
      <section
        className={`account-dialog signin-glass ${styles.card}`}
        aria-labelledby="login-heading"
      >
        <Link className="dialog-close" href="/" aria-label="Back to homepage">
          <X size={20} aria-hidden="true" />
        </Link>
        <SignInContent headingId="login-heading" standalone />
      </section>
    </main>
  );
}
