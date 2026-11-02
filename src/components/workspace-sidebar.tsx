import Link from "next/link";
<<<<<<< HEAD
import { Coffee, House, Leaf, ShieldCheck, Users } from "lucide-react";
import "./workspace-sidebar.css";

export default function WorkspaceSidebar({
  active,
}: {
  active: "team" | "inventory";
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
          href="/inventory"
          aria-current={active === "inventory" ? "page" : undefined}
        >
          <Leaf size={18} />
          Ingredient &amp; Supplier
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
=======
import { Boxes, Coffee, House, ShieldCheck, Users } from "lucide-react";

type WorkspaceSidebarProps = {
  active: "team" | "ingredient";
};

export default function WorkspaceSidebar({ active }: WorkspaceSidebarProps) {
  return (
    <aside className="employee-sidebar" aria-label="Workspace navigation">
      <Link href="/" className="employee-brand">
        <Coffee size={30} strokeWidth={1.5} />
        <span>
          KitchenSync<span className="employee-brand-dot">.</span>
          <small>A LITTLE MORE IN SYNC.</small>
        </span>
      </Link>
      <div className="employee-workspace-label">YOUR WORKSPACE</div>
      <nav aria-label="Workspace sections">
        <Link href="/" className="employee-nav-link">
          <House size={18} /> Homepage
        </Link>
        <Link
          href="/employees/new"
          className={`employee-nav-link ${active === "team" ? "employee-nav-active" : ""}`}
          aria-current={active === "team" ? "page" : undefined}
        >
          <Users size={18} /> Team
          {active === "team" && <span className="employee-nav-dot" />}
        </Link>
        <Link
          href="/ingredient/setup"
          className={`employee-nav-link ${active === "ingredient" ? "employee-nav-active" : ""}`}
          aria-current={active === "ingredient" ? "page" : undefined}
        >
          <Boxes size={18} /> Ingredient &amp; Supplier
          {active === "ingredient" && <span className="employee-nav-dot" />}
        </Link>
      </nav>
      <div className="employee-sidebar-note">
        <Coffee size={29} strokeWidth={1.2} />
        <p>A good kitchen starts with a great team.</p>
        <span>Make room for your people.</span>
      </div>
      <div className="employee-owner">
        <span className="employee-owner-icon">
          <ShieldCheck size={19} />
        </span>
        <div>
          Company owner<small>Owner workspace · UI preview</small>
        </div>
>>>>>>> c9a4b397f89906d7e6d9e65c472f8b27b952cfa3
      </div>
    </aside>
  );
}
