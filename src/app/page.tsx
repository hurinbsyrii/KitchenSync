import Homepage from "@/components/homepage";
import { redirectSignedIn } from "@/lib/backend/server";

export default async function Home() {
  await redirectSignedIn();
  return <Homepage />;
}
