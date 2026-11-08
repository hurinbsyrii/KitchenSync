import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SignInContent } from "@/components/sign-in-dialog";
import { redirectSignedIn } from "@/lib/backend/server";
export default async function LoginPage() {
  await redirectSignedIn();
  return (
    <main className="registration-scene">
      <div style={{ maxWidth: 480, margin: "8vh auto", padding: 28 }}>
        <SignInContent headingId="login-heading" />
        <p>
          <Link className="registration-back-link" href="/">
            <ArrowLeft size={15} aria-hidden="true" />
            Back to homepage
          </Link>
        </p>
      </div>
    </main>
  );
}
