/** The one dialog frame every modal of the app uses. */
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

interface DialogProps {
  title: ReactNode;
  /** Id of the heading, for aria-labelledby and for the guided tour. */
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}

export function Dialog({ title, titleId, onClose, children, footer, width = 520 }: DialogProps) {
  const frame = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  // Focus moves into the dialog and back to where it was; Escape closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!frame.current?.contains(document.activeElement)) frame.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={frame}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ maxWidth: width }}
      >
        <header className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>
  );
}
