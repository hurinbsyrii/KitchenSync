import Link from "next/link";
import type { Workspace } from "@/lib/backend/types";
import "./workspace-guide.css";

export function WorkspaceGuide({ data }: { data: Workspace }) {
  const steps = [
    {
      title: "Add suppliers",
      detail: "Save the businesses you buy ingredients from.",
      href: "/ingredient/setup?tab=suppliers",
      done: data.suppliers.length > 0,
    },
    {
      title: "Add ingredients",
      detail: "Choose a supplier, measurement unit, and minimum stock.",
      href: "/ingredient/setup",
      done: data.ingredients.length > 0,
    },
    {
      title: "Build your menu",
      detail: "Set dish prices and ingredients needed per serving.",
      href: "/menu",
      done: data.menu.some((item) => item.available && item.recipes.length > 0),
    },
    {
      title: "Receive stock",
      detail: "Review a receipt and confirm quantities and expiry dates.",
      href: "/inventory",
      done: data.receipts.length > 0,
    },
    {
      title: "Publish restaurant",
      detail:
        "Review restaurant details and make your menu visible to customers.",
      href: "/dashboard?tab=settings",
      done: data.company.published,
    },
  ];
  const next = steps.findIndex((step) => !step.done);
  const completed = steps.filter((step) => step.done).length;
  return (
    <section className="workspace-guide" aria-labelledby="setup-guide-title">
      <div className="workspace-guide-heading">
        <div>
          <h2 id="setup-guide-title">
            {next < 0
              ? "Your restaurant is set up"
              : "Start here. Get ready to take orders."}
          </h2>
          <p>
            {next < 0
              ? "Keep stock up to date and review incoming orders. You can revisit any setup step below."
              : "Follow these steps in order. Your progress updates as you save your work."}
          </p>
        </div>
        <span className="workspace-guide-progress">
          {completed} of {steps.length} complete
        </span>
      </div>
      <ol className="workspace-guide-steps">
        {steps.map((step, index) => (
          <li
            key={step.title}
            data-state={step.done ? "done" : index === next ? "next" : "later"}
          >
            <span className="workspace-guide-number" aria-hidden="true">
              {step.done ? "✓" : index + 1}
            </span>
            <div>
              <span className="workspace-guide-status">
                {step.done
                  ? "Complete"
                  : index === next
                    ? "Do this next"
                    : `Step ${index + 1}`}
              </span>
              <h3>
                <Link href={step.href}>{step.title}</Link>
              </h3>
              <p>{step.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="workspace-guide-actions">
        <Link href={next < 0 ? "/dashboard?tab=orders" : steps[next].href}>
          {next < 0 ? "Review orders" : `Continue: ${steps[next].title}`}{" "}
          <span aria-hidden="true">→</span>
        </Link>
        <span>
          Setup progress reflects saved records; check stock availability before
          accepting orders.
        </span>
      </div>
    </section>
  );
}

/** "STEP 4 OF 5 · RECEIVE STOCK" -> "Step 4 of 5 · Receive stock". */
function sentenceCase(text: string) {
  return text
    .toLowerCase()
    .replace(
      /(^|·\s*)([a-z])/g,
      (_, lead: string, letter: string) => lead + letter.toUpperCase(),
    );
}

export function WorkflowHint({
  step,
  title,
  children,
}: {
  step: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <aside className="workspace-flow-hint" aria-label="Workflow guidance">
      <h2>{title}</h2>
      <p className="workspace-flow-step">{sentenceCase(step)}</p>
      <div>{children}</div>
    </aside>
  );
}
