import type { ReactNode } from "react";
import styles from "./table-order-frame.module.css";

export function TableOrderFrame({
  label,
  count,
  headingLevel = 2,
  compact = false,
  children,
}: {
  label: string;
  count: number;
  headingLevel?: 2 | 3;
  compact?: boolean;
  children: ReactNode;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <section
      className={compact ? `${styles.frame} ${styles.compact}` : styles.frame}
      aria-label={`${label} orders`}
    >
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
