// Backup files (M6): the JSON format, validation, the merge rules, CSV export and the backup
// reminder. Everything here is pure — the database side lives in src/db/repo.ts
// (exportAllData / importBackup) and the share/download side in src/lib/fileShare.ts.
//
// File format (version 1):
//   { "format": "kalo-backup", "version": 1, "exportedAt": ISO, "appVersion": "0.6.0",
//     "data": { "foods": [], "recipes": [], "logEntries": [], "weights": [], "settings": {} } }
// Records are stored exactly as they are in the database, so export → wipe → import is a
// lossless round trip.
import type { Food, LogEntry, Recipe, RecipeIngredient, Settings, WeightEntry } from '../db/model';
import { MASCOT_NAME_MAX, SCHEMA_VERSION } from '../db/model';
import { entryCalories, recipePerServing } from './calories';
import { addDays, diffDays, isValidDateKey, toDateKey, todayKey, type DateKey } from './dates';
import { isMeal } from './meals';
import { isValidCalories, isValidGoal, isValidQuantity, isValidWeight } from './validation';

export const BACKUP_FORMAT = 'kalo-backup';
/** Bump when the file layout changes in a way older apps can't read. */
export const BACKUP_VERSION = 1;

/** Everything Kalo stores. `settings` is absent if the app was never set up. */
export interface BackupData {
  foods: Food[];
  recipes: Recipe[];
  logEntries: LogEntry[];
  weights: WeightEntry[];
  settings?: Settings;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  appVersion: string;
  data: BackupData;
}

// ---- export ----

/**
 * Wrap the database contents in a backup file. The settings inside record this export as the
 * last backup, so a restore from this file is identical to the database right after the export
 * (when repo `markBackedUp(exportedAt)` has run).
 */
export function buildBackup(data: BackupData, exportedAt: string, appVersion: string): BackupFile {
  const copy: BackupData = { ...data };
  if (data.settings) copy.settings = { ...data.settings, lastBackupAt: exportedAt };
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt, appVersion, data: copy };
}

export function serializeBackup(file: BackupFile): string {
  return JSON.stringify(file, null, 1);
}

/** "kalo-backup-2026-12-05.json" (local day). */
export function backupFileName(now: Date = new Date()): string {
  return `kalo-backup-${toDateKey(now)}.json`;
}

export function csvFileName(kind: 'log' | 'weights', now: Date = new Date()): string {
  return `kalo-${kind}-${toDateKey(now)}.csv`;
}

// ---- reading a file ----

export type ParseResult = { ok: true; file: BackupFile } | { ok: false; error: string };

export const BACKUP_ERRORS = {
  notBackup: 'This file isn’t a Kalo backup. Choose a file named like kalo-backup-….json.',
  newer:
    'This backup was made by a newer version of Kalo. Update the app (close and reopen it), then try again.',
  damaged: 'This backup file looks damaged, so nothing was restored.',
  empty: 'This file is empty.',
} as const;

/** Thrown inside the validators; turned into the friendly "damaged" message. */
class Damaged extends Error {}

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(what: string): never {
  throw new Damaged(what);
}

function str(
  o: Obj,
  key: string,
  { optional = false, allowEmpty = false } = {},
): string | undefined {
  const v = o[key];
  if (v === undefined && optional) return undefined;
  if (typeof v !== 'string' || (!allowEmpty && v.trim() === '')) fail(`bad ${key}`);
  return v;
}

function reqStr(o: Obj, key: string): string {
  return str(o, key) as string;
}

function num(
  o: Obj,
  key: string,
  valid: (n: number) => boolean,
  optional = false,
): number | undefined {
  const v = o[key];
  if (v === undefined && optional) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || !valid(v)) fail(`bad ${key}`);
  return v;
}

function bool(o: Obj, key: string): boolean {
  const v = o[key];
  if (typeof v !== 'boolean') fail(`bad ${key}`);
  return v;
}

function optBool(o: Obj, key: string): boolean | undefined {
  return o[key] === undefined ? undefined : bool(o, key);
}

function timestampField(o: Obj, key: string, optional = false): string | undefined {
  const v = str(o, key, { optional });
  if (v !== undefined && Number.isNaN(Date.parse(v))) fail(`bad ${key}`);
  return v;
}

function dateField(o: Obj, key: string, optional = false): DateKey | undefined {
  const v = o[key];
  if (v === undefined && optional) return undefined;
  if (!isValidDateKey(v)) fail(`bad ${key}`);
  return v;
}

/** Set `key` on `target` only when the value is present (keeps optional fields truly absent). */
function opt<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined,
): void {
  if (value !== undefined) target[key] = value;
}

const anyCount = (n: number) => Number.isInteger(n) && n >= 0;

function readFood(raw: unknown): Food {
  if (!isObj(raw)) fail('food');
  const food: Food = {
    id: reqStr(raw, 'id'),
    name: reqStr(raw, 'name'),
    calories: num(raw, 'calories', isValidCalories)!,
    favorite: bool(raw, 'favorite'),
    useCount: num(raw, 'useCount', anyCount)!,
    createdAt: timestampField(raw, 'createdAt')!,
    updatedAt: timestampField(raw, 'updatedAt')!,
    archived: bool(raw, 'archived'),
  };
  opt(food, 'servingLabel', str(raw, 'servingLabel', { optional: true }));
  opt(food, 'lastUsedAt', timestampField(raw, 'lastUsedAt', true));
  return food;
}

function readIngredient(raw: unknown): RecipeIngredient {
  if (!isObj(raw)) fail('ingredient');
  const ingredient: RecipeIngredient = {
    name: reqStr(raw, 'name'),
    calories: num(raw, 'calories', isValidCalories)!,
    quantity: num(raw, 'quantity', isValidQuantity)!,
  };
  opt(ingredient, 'foodId', str(raw, 'foodId', { optional: true }));
  return ingredient;
}

function readRecipe(raw: unknown): Recipe {
  if (!isObj(raw)) fail('recipe');
  if (!Array.isArray(raw.ingredients)) fail('ingredients');
  const recipe: Recipe = {
    id: reqStr(raw, 'id'),
    name: reqStr(raw, 'name'),
    ingredients: raw.ingredients.map(readIngredient),
    servings: num(raw, 'servings', isValidQuantity)!,
    favorite: bool(raw, 'favorite'),
    useCount: num(raw, 'useCount', anyCount)!,
    createdAt: timestampField(raw, 'createdAt')!,
    updatedAt: timestampField(raw, 'updatedAt')!,
    archived: bool(raw, 'archived'),
  };
  opt(recipe, 'servingLabel', str(raw, 'servingLabel', { optional: true }));
  opt(recipe, 'notes', str(raw, 'notes', { optional: true }));
  opt(recipe, 'lastUsedAt', timestampField(raw, 'lastUsedAt', true));
  if (!isValidCalories(recipePerServing(recipe.ingredients, recipe.servings))) fail('serving');
  return recipe;
}

const SOURCE_TYPES: readonly string[] = ['quick', 'food', 'recipe'];

function readLogEntry(raw: unknown): LogEntry {
  if (!isObj(raw)) fail('entry');
  const sourceType = raw.sourceType;
  if (typeof sourceType !== 'string' || !SOURCE_TYPES.includes(sourceType)) fail('sourceType');
  const entry: LogEntry = {
    id: reqStr(raw, 'id'),
    date: dateField(raw, 'date')!,
    sourceType: sourceType as LogEntry['sourceType'],
    name: reqStr(raw, 'name'),
    caloriesPerUnit: num(raw, 'caloriesPerUnit', isValidCalories)!,
    quantity: num(raw, 'quantity', isValidQuantity)!,
    createdAt: timestampField(raw, 'createdAt')!,
    updatedAt: timestampField(raw, 'updatedAt')!,
  };
  if (raw.meal !== undefined) {
    if (!isMeal(raw.meal)) fail('meal');
    entry.meal = raw.meal;
  }
  opt(entry, 'sourceId', str(raw, 'sourceId', { optional: true }));
  if (!isValidCalories(entryCalories(entry))) fail('entry total');
  return entry;
}

function readWeight(raw: unknown): WeightEntry {
  if (!isObj(raw)) fail('weight');
  const entry: WeightEntry = {
    id: reqStr(raw, 'id'),
    date: dateField(raw, 'date')!,
    weightLb: num(raw, 'weightLb', isValidWeight)!,
    createdAt: timestampField(raw, 'createdAt')!,
  };
  opt(entry, 'note', str(raw, 'note', { optional: true }));
  opt(entry, 'updatedAt', timestampField(raw, 'updatedAt', true));
  return entry;
}

function readSettings(raw: unknown): Settings {
  if (!isObj(raw)) fail('settings');
  const settings: Settings = {
    id: 'singleton',
    dailyCalorieGoal: num(raw, 'dailyCalorieGoal', isValidGoal)!,
    showMeals: bool(raw, 'showMeals'),
    schemaVersion: SCHEMA_VERSION,
  };
  opt(settings, 'goalWeightLb', num(raw, 'goalWeightLb', isValidWeight, true));
  opt(settings, 'lastBackupAt', timestampField(raw, 'lastBackupAt', true));
  opt(settings, 'backupNudgeSnoozedUntil', dateField(raw, 'backupNudgeSnoozedUntil', true));
  // Mascot (M6b). Absent in older files: the defaults apply.
  opt(settings, 'mascotEnabled', optBool(raw, 'mascotEnabled'));
  opt(settings, 'mascotQuiet', optBool(raw, 'mascotQuiet'));
  const mascotName = str(raw, 'mascotName', { optional: true });
  if (mascotName !== undefined && mascotName.trim().length > MASCOT_NAME_MAX) fail('mascotName');
  opt(settings, 'mascotName', mascotName?.trim());
  return settings;
}

function readList<T extends { id: string }>(value: unknown, read: (raw: unknown) => T): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail('list');
  const rows = value.map(read);
  if (new Set(rows.map((r) => r.id)).size !== rows.length) fail('duplicate id');
  return rows;
}

/**
 * Read and check a backup file's text. Every record is validated with the same limits the app
 * uses; one bad record rejects the whole file (nothing is ever partly imported).
 */
export function parseBackup(text: string): ParseResult {
  if (text.trim() === '') return { ok: false, error: BACKUP_ERRORS.empty };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: BACKUP_ERRORS.notBackup };
  }
  if (!isObj(json) || json.format !== BACKUP_FORMAT) {
    return { ok: false, error: BACKUP_ERRORS.notBackup };
  }
  const version = json.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: BACKUP_ERRORS.damaged };
  }
  if (version > BACKUP_VERSION) return { ok: false, error: BACKUP_ERRORS.newer };

  try {
    const exportedAt = timestampField(json, 'exportedAt')!;
    const appVersion = typeof json.appVersion === 'string' ? json.appVersion : '';
    if (!isObj(json.data)) fail('data');
    const d = json.data;
    const data: BackupData = {
      foods: readList(d.foods, readFood),
      recipes: readList(d.recipes, readRecipe),
      logEntries: readList(d.logEntries, readLogEntry),
      weights: readList(d.weights, readWeight),
    };
    if (new Set(data.weights.map((w) => w.date)).size !== data.weights.length) {
      fail('two weigh-ins on one day');
    }
    if (d.settings !== undefined) data.settings = readSettings(d.settings);
    return {
      ok: true,
      file: { format: BACKUP_FORMAT, version, exportedAt, appVersion, data },
    };
  } catch (err) {
    if (err instanceof Damaged) return { ok: false, error: BACKUP_ERRORS.damaged };
    throw err;
  }
}

// ---- preview ----

export interface BackupSummary {
  foods: number;
  recipes: number;
  /** Days with at least one log entry. */
  logDays: number;
  logEntries: number;
  weights: number;
}

export function summarizeData(data: BackupData): BackupSummary {
  return {
    foods: data.foods.length,
    recipes: data.recipes.length,
    logDays: new Set(data.logEntries.map((e) => e.date)).size,
    logEntries: data.logEntries.length,
    weights: data.weights.length,
  };
}

function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** "This file has 12 foods, 3 recipes, 40 log days and 25 weigh-ins." */
export function describeSummary(s: BackupSummary): string {
  const parts = [
    count(s.foods, 'food', 'foods'),
    count(s.recipes, 'recipe', 'recipes'),
    count(s.logDays, 'log day', 'log days'),
  ];
  return `This file has ${parts.join(', ')} and ${count(s.weights, 'weigh-in', 'weigh-ins')}.`;
}

export function hasAnyData(s: BackupSummary): boolean {
  return s.foods + s.recipes + s.logEntries + s.weights > 0;
}

// ---- merge ----
//
// Rules (PROJECT.md §5.6 "merge by id, newer updatedAt wins"):
// - Foods, recipes, log entries: matched by id. Only on one side → kept. On both → the one with
//   the newer updatedAt wins; a tie keeps this phone's copy.
// - Weigh-ins: one per day (unique date index), so they're matched by DATE. Same day on both
//   sides → newer wins. Weigh-ins saved before M5 have no updatedAt: their createdAt counts
//   instead (it's when they were last written). A tie keeps this phone's copy. If the winner's id
//   is also used by a weigh-in on another day (only possible with hand-edited files), the newer of
//   those two is kept.
// - Settings: this phone's settings stay as they are (goal, goal weight, meals, last backup).
//   The file's settings are used only if this phone has none. "Replace all" uses the file's.

export interface MergeStats {
  /** Rows only in the file, now added. */
  added: number;
  /** Rows on both sides where the file's copy was newer and replaced this phone's. */
  updated: number;
}

export interface MergeResult {
  data: BackupData;
  stats: MergeStats;
}

interface Stamped {
  id: string;
  createdAt: string;
  updatedAt?: string;
}

/** When a row was last written: updatedAt, or createdAt for weigh-ins that predate updatedAt. */
export function lastWritten(row: Stamped): number {
  const t = Date.parse(row.updatedAt ?? row.createdAt);
  return Number.isNaN(t) ? 0 : t;
}

function isNewer(incoming: Stamped, current: Stamped): boolean {
  return lastWritten(incoming) > lastWritten(current);
}

function mergeById<T extends Stamped>(
  current: readonly T[],
  incoming: readonly T[],
  stats: MergeStats,
): T[] {
  const byId = new Map(current.map((row) => [row.id, row]));
  for (const row of incoming) {
    const mine = byId.get(row.id);
    if (!mine) {
      byId.set(row.id, row);
      stats.added++;
    } else if (isNewer(row, mine)) {
      byId.set(row.id, row);
      stats.updated++;
    }
  }
  return [...byId.values()];
}

function mergeWeights(
  current: readonly WeightEntry[],
  incoming: readonly WeightEntry[],
  stats: MergeStats,
): WeightEntry[] {
  const byDate = new Map(current.map((w) => [w.date, w]));
  for (const w of incoming) {
    const mine = byDate.get(w.date);
    if (!mine) {
      byDate.set(w.date, w);
      stats.added++;
    } else if (isNewer(w, mine)) {
      byDate.set(w.date, w);
      stats.updated++;
    }
  }
  // Ids must stay unique too (primary key): keep the newer of two rows sharing an id.
  const byId = new Map<string, WeightEntry>();
  for (const w of byDate.values()) {
    const other = byId.get(w.id);
    if (!other || isNewer(w, other)) byId.set(w.id, w);
  }
  return [...byId.values()];
}

/** Merge a backup into this phone's data (see the rules above). Pure: returns the new tables. */
export function mergeBackupData(current: BackupData, incoming: BackupData): MergeResult {
  const stats: MergeStats = { added: 0, updated: 0 };
  const data: BackupData = {
    foods: mergeById(current.foods, incoming.foods, stats),
    recipes: mergeById(current.recipes, incoming.recipes, stats),
    logEntries: mergeById(current.logEntries, incoming.logEntries, stats),
    weights: mergeWeights(current.weights, incoming.weights, stats),
  };
  const settings = current.settings ?? incoming.settings;
  if (settings) data.settings = settings;
  return { data, stats };
}

/** "Merged: 12 added, 3 updated." / "Nothing new — this phone already had everything." */
export function describeMerge({ added, updated }: MergeStats): string {
  if (added === 0 && updated === 0) return 'Nothing new — this phone already had everything.';
  const parts: string[] = [];
  if (added) parts.push(`${added.toLocaleString('en-US')} added`);
  if (updated) parts.push(`${updated.toLocaleString('en-US')} updated`);
  return `Merged backup: ${parts.join(', ')}.`;
}

// ---- CSV ----

/**
 * One CSV field (RFC 4180): quoted when it holds a comma, quote or line break; quotes doubled.
 * Text that a spreadsheet would run as a formula (starting with = + - @) gets a leading
 * apostrophe, so a food named "=1+1" shows as text.
 */
export function csvField(value: string | number | undefined, { text = false } = {}): string {
  if (value === undefined) return '';
  let s = String(value);
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const BOM = String.fromCharCode(0xfeff);

function csv(header: string[], rows: string[][]): string {
  // BOM so Excel reads UTF-8 (accents, "½"); CRLF line ends per RFC 4180.
  return `${BOM}${[header.join(','), ...rows.map((r) => r.join(','))].join('\r\n')}\r\n`;
}

/** Round for a spreadsheet (exact values may be repeating decimals like 1205/6). */
function tidy(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Log entries, oldest first: date, meal, name, servings, calories per serving, calories. */
export function logEntriesCsv(entries: readonly LogEntry[]): string {
  const sorted = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
  );
  return csv(
    ['date', 'meal', 'name', 'servings', 'calories_per_serving', 'calories', 'type'],
    sorted.map((e) => [
      e.date,
      e.meal ?? '',
      csvField(e.name, { text: true }),
      csvField(tidy(e.quantity)),
      csvField(tidy(e.caloriesPerUnit)),
      csvField(entryCalories(e)),
      e.sourceType,
    ]),
  );
}

/** Weigh-ins, oldest first: date, weight (lb), note. */
export function weightsCsv(weights: readonly WeightEntry[]): string {
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  return csv(
    ['date', 'weight_lb', 'note'],
    sorted.map((w) => [w.date, csvField(w.weightLb), csvField(w.note, { text: true })]),
  );
}

// ---- backup reminder ----

/** Remind when the last backup is more than this many days old (or there's never been one). */
export const BACKUP_NUDGE_DAYS = 14;
/** "Not now" hides the reminder for this many days. */
export const BACKUP_SNOOZE_DAYS = 7;

/** Whole local days since the last backup (0 = today), or null if there's never been one. */
export function daysSinceBackup(lastBackupAt: string | undefined, today: DateKey): number | null {
  if (!lastBackupAt) return null;
  const t = Date.parse(lastBackupAt);
  if (Number.isNaN(t)) return null;
  return Math.max(0, diffDays(toDateKey(new Date(t)), today));
}

/** "Last backup: today" / "yesterday" / "3 days ago" / "never". */
export function lastBackupText(
  lastBackupAt: string | undefined,
  today: DateKey = todayKey(),
): string {
  const days = daysSinceBackup(lastBackupAt, today);
  if (days === null) return 'Never';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days.toLocaleString('en-US')} days ago`;
}

export interface NudgeInput {
  hasData: boolean;
  settings: Pick<Settings, 'lastBackupAt' | 'backupNudgeSnoozedUntil'>;
  today: DateKey;
}

/**
 * Show the Today backup reminder? Only with data to lose, when the last backup is more than
 * 14 days old (or never), and not while snoozed.
 */
export function shouldNudgeBackup({ hasData, settings, today }: NudgeInput): boolean {
  if (!hasData) return false;
  const snooze = settings.backupNudgeSnoozedUntil;
  if (snooze && today < snooze) return false;
  const days = daysSinceBackup(settings.lastBackupAt, today);
  return days === null || days > BACKUP_NUDGE_DAYS;
}

/** The day the reminder may come back after "Not now". */
export function snoozeUntil(today: DateKey): DateKey {
  return addDays(today, BACKUP_SNOOZE_DAYS);
}
