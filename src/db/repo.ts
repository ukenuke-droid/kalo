// The only door to the database. Screens and components import from here (or from ./model for
// types) and never touch Dexie themselves.
//
// Reads come in two flavors: plain async functions, and `use…` hooks that re-render whenever the
// underlying data changes (Dexie liveQuery), so screens never have to refresh by hand.
import { liveQuery } from 'dexie';
import { useEffect, useState } from 'preact/hooks';
import { dayTotal } from '../lib/calories';
import { isValidDateKey, type DateKey } from '../lib/dates';
import { isMeal } from '../lib/meals';
import { isValidCalories, isValidGoal, isValidQuantity } from '../lib/validation';
import {
  DEFAULT_SETTINGS,
  QUICK_ADD_NAME,
  SCHEMA_VERSION,
  type LogEntry,
  type Meal,
  type Settings,
} from './model';
import { db } from './schema';

// ---- helpers ----

let lastTimestamp = 0;

/** ISO timestamp, strictly increasing within a session so createdAt always sorts in log order. */
function timestamp(): string {
  lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
  return new Date(lastTimestamp).toISOString();
}

/** A random UUID. Falls back to getRandomValues where randomUUID is missing (non-HTTPS pages). */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function cleanName(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed || QUICK_ADD_NAME;
}

function assertEntry(entry: LogEntry): void {
  if (!isValidDateKey(entry.date)) throw new RangeError(`Invalid date: ${entry.date}`);
  if (!isValidCalories(entry.caloriesPerUnit)) {
    throw new RangeError(`Calories out of range: ${entry.caloriesPerUnit}`);
  }
  if (!isValidQuantity(entry.quantity)) throw new RangeError(`Invalid quantity: ${entry.quantity}`);
  if (!isValidCalories(Math.round(entry.caloriesPerUnit * entry.quantity))) {
    throw new RangeError('Entry total is over 10,000 calories');
  }
  if (entry.meal !== undefined && !isMeal(entry.meal)) {
    throw new RangeError(`Unknown meal: ${String(entry.meal)}`);
  }
}

// ---- settings ----

export interface SettingsState {
  /** Stored settings, or the defaults when nothing is stored yet. */
  settings: Settings;
  /** True until the user saves (or skips) the first-run goal screen. */
  firstRun: boolean;
}

export async function getSettingsState(): Promise<SettingsState> {
  const stored = await db.settings.get('singleton');
  return stored
    ? { settings: { ...DEFAULT_SETTINGS, ...stored }, firstRun: false }
    : { settings: { ...DEFAULT_SETTINGS }, firstRun: true };
}

export async function getSettings(): Promise<Settings> {
  return (await getSettingsState()).settings;
}

export type SettingsPatch = Partial<Omit<Settings, 'id' | 'schemaVersion'>>;

/** Merge `patch` into the stored settings (creating them from the defaults on first save). */
export async function saveSettings(patch: SettingsPatch = {}): Promise<Settings> {
  if (patch.dailyCalorieGoal !== undefined && !isValidGoal(patch.dailyCalorieGoal)) {
    throw new RangeError(`Goal out of range: ${patch.dailyCalorieGoal}`);
  }
  return db.transaction('rw', db.settings, async () => {
    const current = await getSettings();
    const next: Settings = {
      ...current,
      ...patch,
      id: 'singleton',
      schemaVersion: SCHEMA_VERSION,
    };
    await db.settings.put(next);
    return next;
  });
}

// ---- log entries ----

export interface NewLogEntry {
  date: DateKey;
  caloriesPerUnit: number;
  /** Defaults to 1. */
  quantity?: number;
  /** Blank → "Quick add". */
  name?: string;
  meal?: Meal;
  /** Defaults to 'quick'. */
  sourceType?: LogEntry['sourceType'];
  sourceId?: string;
}

export async function addLogEntry(input: NewLogEntry): Promise<LogEntry> {
  const now = timestamp();
  const entry: LogEntry = {
    id: newId(),
    date: input.date,
    sourceType: input.sourceType ?? 'quick',
    name: cleanName(input.name),
    caloriesPerUnit: input.caloriesPerUnit,
    quantity: input.quantity ?? 1,
    createdAt: now,
    updatedAt: now,
  };
  if (input.meal) entry.meal = input.meal;
  if (input.sourceId) entry.sourceId = input.sourceId;
  assertEntry(entry);
  await db.logEntries.add(entry);
  return entry;
}

/** Editable fields. Pass `meal: undefined` to clear the meal. */
export type LogEntryPatch = Partial<
  Pick<LogEntry, 'date' | 'name' | 'caloriesPerUnit' | 'quantity' | 'meal'>
>;

export async function updateLogEntry(id: string, patch: LogEntryPatch): Promise<LogEntry> {
  return db.transaction('rw', db.logEntries, async () => {
    const current = await db.logEntries.get(id);
    if (!current) throw new Error(`No log entry ${id}`);
    const next: LogEntry = { ...current, ...patch, updatedAt: timestamp() };
    if ('name' in patch) next.name = cleanName(patch.name);
    if ('meal' in patch && !patch.meal) delete next.meal;
    assertEntry(next);
    await db.logEntries.put(next);
    return next;
  });
}

/** Hard-delete an entry. Returns it so the caller can offer Undo (see restoreLogEntry). */
export async function deleteLogEntry(id: string): Promise<LogEntry | undefined> {
  return db.transaction('rw', db.logEntries, async () => {
    const entry = await db.logEntries.get(id);
    if (entry) await db.logEntries.delete(id);
    return entry;
  });
}

/** Put a deleted entry back exactly as it was (same id and createdAt, so same place in the list). */
export async function restoreLogEntry(entry: LogEntry): Promise<void> {
  assertEntry(entry);
  await db.logEntries.put(entry);
}

/** A day's entries in the order they were logged. */
export async function listEntriesForDate(date: DateKey): Promise<LogEntry[]> {
  const entries = await db.logEntries.where('date').equals(date).toArray();
  return entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export async function getDayTotal(date: DateKey): Promise<number> {
  return dayTotal(await listEntriesForDate(date));
}

// ---- everything ----

/** Delete every row in every table (tests; M6 "replace all" restore). */
export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
}

// ---- reactive reads ----

export interface Live<T> {
  /** Latest result; undefined until the first one arrives. Keeps the previous result while a
   * changed query (new deps) loads, so the screen doesn't flash empty. */
  data: T | undefined;
  error: unknown;
}

/**
 * Subscribe to a query and re-render whenever its data changes. `query` may only read through
 * Dexie (it's a liveQuery), so call repo functions from it.
 */
export function useLive<T>(query: () => Promise<T>, deps: readonly unknown[]): Live<T> {
  const [state, setState] = useState<Live<T>>({ data: undefined, error: undefined });
  useEffect(() => {
    const subscription = liveQuery(query).subscribe({
      next: (data) => setState({ data, error: undefined }),
      error: (error: unknown) => {
        console.error('Kalo database error', error);
        setState((prev) => ({ data: prev.data, error }));
      },
    });
    return () => subscription.unsubscribe();
    // The caller's deps describe `query`; it's recreated every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function useSettingsState(): Live<SettingsState> {
  return useLive(getSettingsState, []);
}

export function useDayEntries(date: DateKey): LogEntry[] | undefined {
  return useLive(() => listEntriesForDate(date), [date]).data;
}
