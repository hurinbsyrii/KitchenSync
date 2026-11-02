import Link from "next/link";
import { Boxes, Coffee, House, Leaf, ShieldCheck, Users } from "lucide-react";
import "./workspace-sidebar.css";

export default function WorkspaceSidebar({
  active,
}: {
  active: "team" | "inventory" | "ingredient";
}) {
  return (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <Link href="/" className="workspace-brand">
        <Coffee size={30} strokeWidth={1.4} />
        <span>
          KitchenSync<span className="workspace-dot">.</span>
          <small>A LITTLE MORE IN SYNC.</small>
        </span>
      </Link>
      <p className="workspace-label">YOUR WORKSPACE</p>
      <nav aria-label="Workspace">
        <Link href="/">
          <House size={18} />
          Homepage
        </Link>
        <Link
          href="/employees/new"
          aria-current={active === "team" ? "page" : undefined}
        >
          <Users size={18} />
          Team
        </Link>
        <Link
          href="/ingredient/setup"
          aria-current={active === "ingredient" ? "page" : undefined}
        >
          <Boxes size={18} />
          Ingredient &amp; Supplier
        </Link>
        <Link
          href="/inventory"
          aria-current={active === "inventory" ? "page" : undefined}
        >
          <Leaf size={18} />
          Inventory
        </Link>
      </nav>
      <div className="workspace-sidebar-note">
        <Coffee size={27} strokeWidth={1.2} />
        <p>
          Good things
          <br />
          start in the kitchen.
        </p>
        <span>A little care. A lot more in sync.</span>
      </div>
      <div className="workspace-person">
        <ShieldCheck size={19} />
        <span>
          Kitchen workspace<small>Local prototype</small>
        </span>
      </div>
    </aside>
  );
}
