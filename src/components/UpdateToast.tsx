// "Update available · Reload" (PROJECT.md §6). Shown when a new version has installed and is
// waiting. Nothing reloads until the user taps Reload, so an update never interrupts an entry.
// Rendered inside <ToastHost>, above the regular toast, so an "Undo" toast never hides it.
import { useEffect, useState } from 'preact/hooks';
import { applyUpdate, getPwaState, subscribePwa, type PwaState } from '../lib/pwa';
import { CloseIcon } from './icons';

export function usePwaState(): PwaState {
  const [state, setState] = useState(getPwaState);
  useEffect(() => {
    setState(getPwaState());
    return subscribePwa(setState);
  }, []);
  return state;
}

export function UpdateToast() {
  const { updateAvailable } = usePwaState();
  const [hidden, setHidden] = useState(false);
  const [reloading, setReloading] = useState(false);
  if (!updateAvailable || hidden) return null;
  return (
    <div class="toast toast--update">
      <span class="toast-message">Update available</span>
      <button
        type="button"
        class="toast-action"
        disabled={reloading}
        onClick={() => {
          setReloading(true);
          void applyUpdate();
        }}
      >
        Reload
      </button>
      <button
        type="button"
        class="toast-action toast-close"
        aria-label="Not now"
        onClick={() => setHidden(true)}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
