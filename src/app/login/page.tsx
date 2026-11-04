import Link from "next/link";
import { SignInContent } from "@/components/sign-in-dialog";
import { redirectSignedIn } from "@/lib/backend/server";
export default async function LoginPage() {
  await redirectSignedIn();
  return (
    <main style={{ maxWidth: 480, margin: "8vh auto", padding: 28 }}>
      <SignInContent headingId="login-heading" />
      <p>
        <Link href="/">Back to homepage</Link>
      </p>
    </main>
  );
}
