import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import BrandLogo from "@/components/brand-logo";
import { SignInContent } from "@/components/sign-in-dialog";
import { redirectSignedIn } from "@/lib/backend/server";
import styles from "./login.module.css";

export default async function LoginPage() {
  await redirectSignedIn();
  return (
    <main className={styles.scene}>
      <div className={styles.layout}>
        <section className={styles.card} aria-labelledby="login-heading">
          <header className={styles.cardHeader}>
            <BrandLogo className={styles.brand} tagline={false} />
            <Link className={styles.signUp} href="/register">
              Sign up
            </Link>
          </header>
          <SignInContent headingId="login-heading" standalone />
          <footer className={styles.cardFooter}>
            <Link href="/">
              <ArrowLeft size={16} aria-hidden="true" />
              Back to homepage
            </Link>
          </footer>
        </section>
        <div className={styles.photo} aria-hidden="true">
          <Image
            src="/images/cafe-morning.webp"
            alt=""
            fill
            sizes="(max-width: 759px) 1px, 420px"
          />
        </div>
      </div>
    </main>
  );
}
