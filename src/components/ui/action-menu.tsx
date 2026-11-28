'use client';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const items = () =>
    Array.from(menu.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled)') ?? []);
  const position = useCallback(() => {
    const popup = menu.current,
      button = trigger.current;
    if (!popup?.matches(':popover-open') || !button) return;
    const anchor = button.getBoundingClientRect();
    if (
      anchor.bottom < 0 ||
      anchor.top > innerHeight ||
      anchor.right < 0 ||
      anchor.left > innerWidth
    ) {
      popup.hidePopover();
      return;
    }
    const bounds = popup.getBoundingClientRect();
    const below = innerHeight - anchor.bottom - 8;
    const above = anchor.top - 8;
    const top =
      bounds.height <= below || below >= above ? anchor.bottom + 6 : anchor.top - bounds.height - 6;
    popup.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, innerWidth - bounds.width - 8))}px`;
    popup.style.top = `${Math.max(8, Math.min(top, innerHeight - bounds.height - 8))}px`;
  }, []);
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    const observer = new ResizeObserver(position);
    if (menu.current) observer.observe(menu.current);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      observer.disconnect();
    };
  }, [open, position]);
  function show(last = false) {
    const popup = menu.current;
    if (!popup) return;
    trigger.current?.focus({ preventScroll: true });
    popup.showPopover();
    position();
    const actions = items();
    for (const action of actions) {
      action.setAttribute('role', 'menuitem');
      action.tabIndex = -1;
    }
    (last ? actions.at(-1) : actions[0])?.focus({ preventScroll: true });
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="btn btn-ghost btn-icon row-action-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() =>
          menu.current?.matches(':popover-open') ? menu.current.hidePopover() : show()
        }
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show(event.key === 'ArrowUp');
          }
        }}
      >
        <MoreHorizontal size={18} />
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="row-action-menu"
        onToggle={(event) => setOpen(event.newState === 'open')}
        onBlur={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget) &&
            event.currentTarget.matches(':popover-open')
          )
            event.currentTarget.hidePopover();
        }}
        onClick={(event) => {
          if (
            (event.target as Element).closest('a,button') &&
            menu.current?.matches(':popover-open')
          )
            menu.current.hidePopover();
        }}
        onKeyDown={(event) => {
          if (!event.currentTarget.contains(event.target as Node)) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            menu.current?.hidePopover();
            trigger.current?.focus({ preventScroll: true });
            return;
          }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const actions = items();
          if (!actions.length) return;
          const current = actions.indexOf(document.activeElement as HTMLElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? actions.length - 1
                : (current + (event.key === 'ArrowDown' ? 1 : -1) + actions.length) %
                  actions.length;
          actions[next].focus();
        }}
      >
        {children}
      </div>
    </>
  );
}
