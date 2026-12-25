/** A row that opens to its details. Keeps its own state, so typing inside
 *  never closes it. */
import { useState, type ReactNode } from 'react';

interface FoldProps {
  summary: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function Fold({ summary, defaultOpen = false, children }: FoldProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className="port-item" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="port-header">{summary}</summary>
      {open && <div className="port-body">{children}</div>}
    </details>
  );
}
