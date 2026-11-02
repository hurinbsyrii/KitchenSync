import Link from "next/link";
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
      </div>
    </aside>
  );
}
