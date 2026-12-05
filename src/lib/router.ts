// Tiny hash router. Hash URLs (#/foods) mean GitHub Pages never sees a deep path, so a refresh
// can't 404, and the service worker only ever has to serve index.html.
import { useEffect, useState } from 'preact/hooks';

export interface Route {
  /** First path segment, e.g. "today" for #/today/2026-01-31. */
  name: string;
  /** Remaining decoded path segments, e.g. ["2026-01-31"]. */
  params: string[];
}

export const DEFAULT_ROUTE = 'today';

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Parse `location.hash` ("#/name/param…", "#name", "" …) into a Route. Never throws. */
export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '').split('?')[0];
  const segments = path.split('/').filter(Boolean).map(decode);
  const [name = DEFAULT_ROUTE, ...params] = segments;
  return { name: name.toLowerCase(), params };
}

/** Build an href for a route: href('today', '2026-01-31') → "#/today/2026-01-31". */
export function href(name: string, ...params: string[]): string {
  return '#/' + [name, ...params].map(encodeURIComponent).join('/');
}

/** Navigate to a route (adds a history entry, like tapping a link). */
export function navigate(name: string, ...params: string[]): void {
  location.hash = href(name, ...params);
}

/**
 * Navigate without adding a history entry (e.g. stepping between days on Today), so Back
 * doesn't walk through every day visited. Still fires `hashchange`.
 */
export function replaceRoute(name: string, ...params: string[]): void {
  const next = href(name, ...params);
  if (location.hash !== next) location.replace(next);
}

/** Current route; re-renders on hash changes. */
export function useHashRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
