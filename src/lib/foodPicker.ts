// Ordering and search for the Add sheet (PROJECT.md §5.2). Pure functions over "loggable" items,
// so the sheet doesn't care whether an item is a saved food or (from M3) a recipe.

/**
 * Something the Add sheet can log in one tap. M2 only has foods; M3 adds `'recipe'` (map a
 * Recipe to one of these with its per-serving calories) and every list below just works.
 */
export interface Loggable {
  kind: 'food';
  id: string;
  name: string;
  /** Calories for one serving. */
  calories: number;
  servingLabel?: string;
  favorite: boolean;
  useCount: number;
  lastUsedAt?: string;
}

export interface PickerSections<T extends Loggable = Loggable> {
  favorites: T[];
  /** Used before, not a favorite, newest first (capped at `recentLimit`). */
  recent: T[];
  /** Everything else, most used first. */
  rest: T[];
}

/** How many recent items the Add sheet shows before "the rest". */
export const RECENT_LIMIT = 8;

const byName = (a: Loggable, b: Loggable) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** Most used first; ties by most recently used, then by name. */
export function byUse(a: Loggable, b: Loggable): number {
  return (
    b.useCount - a.useCount ||
    (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '') ||
    byName(a, b)
  );
}

/** Favorites, then Recent (by lastUsedAt), then the rest by useCount. Each item appears once. */
export function pickerSections<T extends Loggable>(
  items: readonly T[],
  recentLimit = RECENT_LIMIT,
): PickerSections<T> {
  const favorites = items.filter((i) => i.favorite).sort(byUse);
  const others = items.filter((i) => !i.favorite);
  const recent = others
    .filter((i) => i.lastUsedAt)
    .sort((a, b) => b.lastUsedAt!.localeCompare(a.lastUsedAt!) || byName(a, b))
    .slice(0, recentLimit);
  const recentIds = new Set(recent.map((i) => i.id));
  const rest = others.filter((i) => !recentIds.has(i.id)).sort(byUse);
  return { favorites, recent, rest };
}

/** Lowercase, accents stripped, spaces collapsed: "Crème  Brûlée" → "creme brulee". */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word of the query appears somewhere in the name. */
export function matchesSearch(name: string, query: string): boolean {
  const words = normalizeSearch(query).split(' ').filter(Boolean);
  const haystack = normalizeSearch(name);
  return words.every((w) => haystack.includes(w));
}

/**
 * Items matching `query`, best first: names starting with the query, then names with a word
 * starting with it, then any match; within each, favorites first, then most used.
 */
export function searchLoggables<T extends Loggable>(items: readonly T[], query: string): T[] {
  const q = normalizeSearch(query);
  if (!q) return [...items].sort(byUse);
  const rank = (item: T) => {
    const name = normalizeSearch(item.name);
    if (name.startsWith(q)) return 0;
    if (name.includes(` ${q}`)) return 1;
    return 2;
  };
  return items
    .filter((i) => matchesSearch(i.name, q))
    .map((item) => ({ item, rank: rank(item) }))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.item.favorite) - Number(a.item.favorite) ||
        byUse(a.item, b.item),
    )
    .map((r) => r.item);
}
