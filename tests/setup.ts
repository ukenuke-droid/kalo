import { cleanup } from '@testing-library/preact';
import { afterEach } from 'vitest';

// jsdom doesn't implement scrolling; the shell scrolls to top on navigation.
window.scrollTo = () => {};

afterEach(() => {
  cleanup();
  window.location.hash = '';
});
