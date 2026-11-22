import type { ReactNode } from "react";
import styles from "./table-order-frame.module.css";

export function TableOrderFrame({
  label,
  count,
  headingLevel = 2,
  children,
}: {
  label: string;
  count: number;
  headingLevel?: 2 | 3;
  children: ReactNode;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <section className={styles.frame} aria-label={`${label} orders`}>
      <header className={styles.heading}>
        <Heading>{label}</Heading>
        <span>
          {count} {count === 1 ? "order" : "orders"}
        </span>
      </header>
      {children}
    </section>
  );
}
