// Service worker registration and update state.
//
// registerType is 'prompt' (vite.config.ts): when a new version is deployed, the new service
// worker installs in the background and then *waits*. Nothing reloads on its own. The UI can
// subscribe to `updateAvailable` and call `applyUpdate()` when the user taps "Reload"
// (the "Update available — Reload" toast is built in M6).
import { registerSW } from 'virtual:pwa-register';

export interface PwaState {
  /** A new version is installed and waiting; call applyUpdate() to switch to it. */
  updateAvailable: boolean;
  /** The app shell is cached and the app works offline. */
  offlineReady: boolean;
}

type Listener = (state: PwaState) => void;

let state: PwaState = { updateAvailable: false, offlineReady: false };
const listeners = new Set<Listener>();
let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined;

function setState(patch: Partial<PwaState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state);
}

export function initPwa(): void {
  if (!('serviceWorker' in navigator)) return;
  updateSW = registerSW({
    onNeedRefresh: () => setState({ updateAvailable: true }),
    onOfflineReady: () => setState({ offlineReady: true }),
  });
}

export function getPwaState(): PwaState {
  return state;
}

export function subscribePwa(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Activate the waiting service worker; the page reloads once it takes control. */
export async function applyUpdate(): Promise<void> {
  await updateSW?.();
}
