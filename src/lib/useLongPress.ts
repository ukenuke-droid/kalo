// Long-press for touch and mouse, built on pointer events (iOS Safari doesn't fire contextmenu on
// buttons). Spread the returned handlers on the element; its normal onClick still works for a
// short tap, and the click that follows a long press is swallowed.
import { useEffect, useRef } from 'preact/hooks';

export const LONG_PRESS_MS = 450;
/** A finger moving further than this is a scroll, not a press. */
const MOVE_TOLERANCE_PX = 10;

export interface LongPressHandlers {
  onPointerDown: (e: PointerEvent) => void;
  onPointerMove: (e: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onClickCapture: (e: MouseEvent) => void;
  onContextMenu: (e: Event) => void;
}

export function useLongPress(onLongPress: () => void, ms = LONG_PRESS_MS): LongPressHandlers {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const callback = useRef(onLongPress);
  callback.current = onLongPress;

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };

  useEffect(() => cancel, []);

  return {
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      cancel();
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        fired.current = true;
        navigator.vibrate?.(10);
        callback.current();
      }, ms);
    },
    onPointerMove: (e) => {
      if (!start.current) return;
      const dx = e.clientX - start.current.x;
      const dy = e.clientY - start.current.y;
      if (dx * dx + dy * dy > MOVE_TOLERANCE_PX ** 2) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClickCapture: (e) => {
      if (!fired.current) return;
      fired.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    // No browser menu (desktop right-click, Android long-press): the timer above handles it.
    onContextMenu: (e) => {
      e.preventDefault();
    },
  };
}
