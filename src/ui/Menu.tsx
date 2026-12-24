/** A button that opens a small panel below it. */
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

interface MenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: ReactNode;
  icon?: IconName;
  title: string;
  /** A dot on the button: something in this menu is switched on. */
  active?: boolean;
  /** Icon-only button; `title` becomes its accessible name. */
  iconOnly?: boolean;
  align?: 'left' | 'right';
  tourId?: string;
  children: ReactNode;
}

export function Menu({ open, onOpenChange, label, icon, title, active, iconOnly, align = 'left', tourId, children }: MenuProps) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      // The tour's bubble talks about what is in the menu; reading it, or
      // pressing its buttons, must not close the menu.
      if (!root.current?.contains(t) && !t.closest?.('.tour-bubble')) onOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onOpenChange(false); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  return (
    <div className="menu" ref={root}>
      <button
        className={`bar-btn${open ? ' is-on' : ''}`}
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-label={iconOnly ? title : undefined}
        title={title}
        data-tour={tourId}
      >
        {icon && <Icon name={icon} />}
        {!iconOnly && <span className="bar-label">{label}</span>}
        {active && <i className="bar-dot" />}
        {!iconOnly && <Icon name="chevron" size={14} />}
      </button>
      {open && <div className={`menu-panel menu-${align}`}>{children}</div>}
    </div>
  );
}

interface MenuItemProps {
  icon?: IconName;
  label: ReactNode;
  hint?: ReactNode;
  onClick: () => void;
  tourId?: string;
}

export function MenuItem({ icon, label, hint, onClick, tourId }: MenuItemProps) {
  return (
    <button className="menu-item" onClick={onClick} data-tour={tourId}>
      {icon && <Icon name={icon} />}
      <span>{label}{hint && <small>{hint}</small>}</span>
    </button>
  );
}
