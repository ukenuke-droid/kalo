// App-wide toast: one short message at a time, with optional action buttons ("Undo").
//
//   showToast({ message: 'Deleted Toast', actions: [{ label: 'Undo', onClick: restore }] });
//
// <ToastHost /> is rendered once by the app shell. Call showToast() from anywhere (screens, the
// M2 Add sheet, the M6 "Update available — Reload" toast with `duration: null`).
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  message: string;
  actions?: ToastAction[];
  /** Milliseconds before it hides on its own; null keeps it until an action or dismissToast(). */
  duration?: number | null;
}

interface ToastState extends ToastOptions {
  id: number;
}

export const DEFAULT_TOAST_MS = 6000;

let current: ToastState | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Show a toast (replacing any current one). Returns its id for dismissToast(). */
export function showToast(options: ToastOptions): number {
  current = { ...options, id: nextId++ };
  emit();
  return current.id;
}

/** Hide the current toast, or only the toast with this id if one is given. */
export function dismissToast(id?: number): void {
  if (!current || (id !== undefined && current.id !== id)) return;
  current = null;
  emit();
}

/** `children` are pinned toasts shown above the current one (the update toast). */
export function ToastHost({ children }: { children?: ComponentChildren }) {
  const [toast, setToast] = useState<ToastState | null>(current);

  useEffect(() => {
    const listener = () => setToast(current);
    listeners.add(listener);
    listener();
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!toast || toast.duration === null) return;
    const timer = setTimeout(() => dismissToast(toast.id), toast.duration ?? DEFAULT_TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // The live region stays in the DOM so screen readers announce each new message.
  return (
    <div class="toast-region" role="status" aria-live="polite">
      {children}
      {toast && (
        <div class="toast" key={toast.id}>
          <span class="toast-message">{toast.message}</span>
          {toast.actions?.map((action) => (
            <button
              key={action.label}
              type="button"
              class="toast-action"
              onClick={() => {
                dismissToast(toast.id);
                action.onClick();
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
