// Service worker registration and update state.
//
// registerType is 'prompt' (vite.config.ts): when a new version is deployed, the new service
// worker installs in the background and then *waits*. Nothing reloads on its own. The shell shows
// an "Update available · Reload" toast (src/components/UpdateToast.tsx) and calls applyUpdate()
// only when the user taps Reload, so an update never interrupts an entry.
//
// iOS keeps a Home Screen app alive in the background for days, so besides the browser's own
// checks we ask for an update whenever the app comes back to the foreground (at most every
// UPDATE_CHECK_MS).

export interface PwaState {
  /** A new version is installed and waiting; call applyUpdate() to switch to it. */
  updateAvailable: boolean;
  /** The app shell is cached and the app works offline. */
  offlineReady: boolean;
}

type Listener = (state: PwaState) => void;

/** Minimum time between foreground update checks. */
export const UPDATE_CHECK_MS = 10 * 60 * 1000;

let state: PwaState = { updateAvailable: false, offlineReady: false };
const listeners = new Set<Listener>();
let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined;
let lastCheck = 0;

function setState(patch: Partial<PwaState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state);
}

export async function initPwa(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  // Loaded lazily so the rest of the app (and the tests) don't depend on the virtual module.
  const { registerSW } = await import('virtual:pwa-register');
  updateSW = registerSW({
    onNeedRefresh: () => setState({ updateAvailable: true }),
    onOfflineReady: () => setState({ offlineReady: true }),
    onRegisteredSW: (_url, registration) => {
      if (!registration) return;
      lastCheck = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine) return;
        if (Date.now() - lastCheck < UPDATE_CHECK_MS) return;
        lastCheck = Date.now();
        registration.update().catch(() => {
          // Offline or the server is unreachable: try again next time.
        });
      });
    },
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

/** Tests only: pretend the service worker reported something. */
export function setPwaStateForTests(patch: Partial<PwaState>): void {
  setState(patch);
}
