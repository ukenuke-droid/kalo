// In-memory IndexedDB for Dexie. Must load before anything imports src/db.
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/preact';
import { afterEach, vi } from 'vitest';
import { clearAllData } from '../src/db/repo';

// jsdom doesn't implement scrolling; the shell scrolls to top on navigation.
window.scrollTo = () => {};

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  window.location.hash = '';
  await clearAllData();
});
