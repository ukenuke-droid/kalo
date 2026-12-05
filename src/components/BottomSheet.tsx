// Reusable bottom sheet (modal). Used by the Today add/edit forms; M2's Add sheet reuses it.
//
//   <BottomSheet open={open} onClose={close} title="Add food" initialFocus={inputRef}>…</BottomSheet>
//
// - Slides up from the bottom, above the tab bar, and sits on top of the iOS keyboard.
// - Closes on the × button, a tap on the backdrop, or Escape. Focus is trapped inside while open
//   and returns to whatever opened it.
// - While closing it keeps showing its last content, so the parent can drop its data right away.
// - To open the iOS keyboard together with the sheet, call primeKeyboard() in the tap handler that
//   opens it and pass `initialFocus` (see primeKeyboard below).
import { createPortal, type ComponentChildren, type RefObject } from 'preact';
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { CloseIcon } from './icons';

const EXIT_MS = 220;

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Element to focus when the sheet opens. Defaults to the sheet itself (no keyboard). */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Extra class on the sheet, e.g. "sheet--tall" for a full-height sheet. */
  class?: string;
  children: ComponentChildren;
}

// ---- iOS keyboard priming ----

let proxyInput: HTMLInputElement | null = null;
let proxyOpener: Element | null = null;

/**
 * iOS only opens the keyboard when focus() runs inside the tap handler itself, but the sheet's
 * input doesn't exist until after the next render. So: focus an invisible input now (keyboard
 * opens), and the sheet moves focus to its real field once mounted (keyboard stays up).
 * Harmless on desktop. `mode` picks the keypad that opens first ('text' for a search box).
 */
export function primeKeyboard(mode: 'numeric' | 'text' = 'numeric'): void {
  if (!proxyInput) {
    proxyInput = document.createElement('input');
    proxyInput.type = 'text';
    proxyInput.className = 'keyboard-proxy';
    proxyInput.tabIndex = -1;
    proxyInput.setAttribute('aria-hidden', 'true');
    document.body.append(proxyInput);
  }
  proxyInput.inputMode = mode;
  proxyOpener = document.activeElement;
  proxyInput.focus({ preventScroll: true });
}

// ---- keyboard inset ----

/** How far the on-screen keyboard (or anything else) covers the bottom of the layout viewport. */
function useViewportInset(active: boolean): { bottom: number; height: number | null } {
  const [inset, setInset] = useState<{ bottom: number; height: number | null }>({
    bottom: 0,
    height: null,
  });
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const update = () => {
      const layoutHeight = document.documentElement.clientHeight;
      const bottom = Math.max(0, Math.round(layoutHeight - vv.height - vv.offsetTop));
      setInset({ bottom, height: bottom > 0 ? Math.round(vv.height) : null });
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [active]);
  return inset;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function BottomSheet({
  open,
  onClose,
  title,
  initialFocus,
  class: extraClass,
  children,
}: BottomSheetProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Stay mounted through the exit animation, showing the last content we had while open.
  // (Tracked in refs during render so the closing frame never unmounts and re-mounts.)
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const lastChildren = useRef(children);
  const wasOpen = useRef(open);
  const exiting = useRef(false);
  if (open) {
    lastChildren.current = children;
    exiting.current = false;
  } else if (wasOpen.current) {
    exiting.current = true;
  }
  wasOpen.current = open;
  useEffect(() => {
    if (open || !exiting.current) return;
    const timer = setTimeout(() => {
      exiting.current = false;
      rerender(0);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [open]);

  const mounted = open || exiting.current;
  const inset = useViewportInset(mounted);

  // Focus in on open; give focus back on close.
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    returnFocus.current = active === proxyInput ? proxyOpener : active;
    const target = initialFocus?.current ?? sheetRef.current;
    target?.focus({ preventScroll: true });

    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previousOverflow;
      const back = returnFocus.current;
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
      else if (document.activeElement === proxyInput) proxyInput?.blur();
    };
    // initialFocus is a ref; reading it once on open is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!mounted) return null;

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCloseRef.current();
      return;
    }
    if (e.key !== 'Tab' || !sheetRef.current) return;
    const items = Array.from(sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (
      e.shiftKey &&
      (document.activeElement === first || document.activeElement === sheetRef.current)
    ) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const style: Record<string, string> = { '--kb-inset': `${inset.bottom}px` };
  if (inset.height !== null) style['--vv-height'] = `${inset.height}px`;

  return createPortal(
    <div class="sheet-layer" data-state={open ? 'open' : 'closed'} style={style}>
      <div class="sheet-backdrop" onClick={() => open && onCloseRef.current()} />
      <div
        ref={sheetRef}
        class={extraClass ? `sheet ${extraClass}` : 'sheet'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-hidden={open ? undefined : 'true'}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div class="sheet-header">
          <h2 id={titleId} class="sheet-title">
            {title}
          </h2>
          <button
            type="button"
            class="icon-btn sheet-close"
            aria-label="Close"
            onClick={() => open && onCloseRef.current()}
          >
            <CloseIcon />
          </button>
        </div>
        <div class="sheet-body">{open ? children : lastChildren.current}</div>
      </div>
    </div>,
    document.body,
  );
}
