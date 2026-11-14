import type { ReactNode } from "react";

export function LoadingIndicator({
  children = "Loading…",
}: {
  children?: ReactNode;
}) {
  return (
    <div className="app-loading" role="status" aria-live="polite">
      <span className="app-spinner" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
