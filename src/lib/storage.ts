// Persistent storage (PROJECT.md §3): ask the browser not to evict Kalo's data under storage
// pressure. Safari decides on its own (Home Screen apps are usually granted); asking is free and
// silent, so we ask at every launch until it's granted.
export type StorageStatus = 'persisted' | 'best-effort' | 'unknown';

let status: StorageStatus = 'unknown';
const listeners = new Set<(s: StorageStatus) => void>();

function set(next: StorageStatus): void {
  status = next;
  for (const l of listeners) l(status);
}

export async function requestPersistentStorage(): Promise<StorageStatus> {
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!storage?.persist || !storage.persisted) {
    set('unknown');
    return status;
  }
  try {
    const granted = (await storage.persisted()) || (await storage.persist());
    set(granted ? 'persisted' : 'best-effort');
  } catch {
    set('unknown');
  }
  return status;
}

export function getStorageStatus(): StorageStatus {
  return status;
}

export function subscribeStorageStatus(listener: (s: StorageStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
