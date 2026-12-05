// The only door to the database. Screens and components import from here (or from ./model for
// types) and never touch Dexie themselves.
//
// Reads come in two flavors: plain async functions, and `use…` hooks that re-render whenever the
// underlying data changes (Dexie liveQuery), so screens never have to refresh by hand.
import { liveQuery } from 'dexie';
import { useEffect, useState } from 'preact/hooks';
import {
  mergeBackupData,
  type BackupData,
  type BackupFile,
  type BackupSummary,
  type MergeStats,
} from '../lib/backup';
import { dayTotal, entryCalories, recipePerServing } from '../lib/calories';
import { addDays, isValidDateKey, type DateKey } from '../lib/dates';
import type { DayLog } from '../mascot/moods';
import { isMeal } from '../lib/meals';
import type { Loggable } from '../lib/foodPicker';
import {
  isValidCalories,
  isValidGoal,
  isValidQuantity,
  isValidWeight,
  NAME_MAX,
  NOTES_MAX,
  roundWeight,
  SERVING_LABEL_MAX,
  WEIGHT_NOTE_MAX,
} from '../lib/validation';
import {
  DEFAULT_SETTINGS,
  MASCOT_NAME_MAX,
  QUICK_ADD_NAME,
  SCHEMA_VERSION,
  type Food,
  type LogEntry,
  type Meal,
  type Recipe,
  type RecipeIngredient,
  type Settings,
  type WeightEntry,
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
  if (patch.goalWeightLb !== undefined && !isValidWeight(patch.goalWeightLb)) {
    throw new RangeError(`Goal weight out of range: ${patch.goalWeightLb}`);
  }
  if ('mascotName' in patch) {
    // Trimmed; blank means "back to the default name" (the key is removed).
    const name = patch.mascotName?.trim() ?? '';
    if (name.length > MASCOT_NAME_MAX) throw new RangeError('Mascot name too long');
    patch = { ...patch, mascotName: name === '' ? undefined : name };
  }
  return db.transaction('rw', db.settings, async () => {
    const current = await getSettings();
    const next: Settings = {
      ...current,
      ...patch,
      id: 'singleton',
      schemaVersion: SCHEMA_VERSION,
    };
    // An optional field patched to undefined is removed (`goalWeightLb: undefined` clears the
    // goal weight), so stored rows never carry undefined-valued keys.
    for (const key of Object.keys(next) as (keyof Settings)[]) {
      if (next[key] === undefined) delete next[key];
    }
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

/**
 * Calories per logged day for every day from `from` to `to` (inclusive), in one range query on the
 * `date` index (History's month grid). Days with no entries are absent from the map; a day whose
 * entries add up to 0 is present with 0. Each day sums rounded entries, like `dayTotal`.
 */
export async function getDayTotals(from: DateKey, to: DateKey): Promise<Map<DateKey, number>> {
  if (!isValidDateKey(from) || !isValidDateKey(to)) {
    throw new RangeError(`Invalid date range: ${from} – ${to}`);
  }
  const totals = new Map<DateKey, number>();
  if (from > to) return totals;
  const entries = await db.logEntries.where('date').between(from, to, true, true).toArray();
  for (const entry of entries) {
    totals.set(entry.date, (totals.get(entry.date) ?? 0) + entryCalories(entry));
  }
  return totals;
}

/** Hard-delete several entries at once (Undo for "copy from another day"). */
export async function deleteLogEntries(ids: readonly string[]): Promise<void> {
  await db.logEntries.bulkDelete([...ids]);
}

export interface CopyEntriesOptions {
  from: DateKey;
  to: DateKey;
  /** Copy only this meal's entries. Omit to copy the whole day. */
  meal?: Meal;
}

/**
 * Copy a day's entries (or one meal's) onto another day as new entries, in their original order.
 * Snapshots are copied as they are, so a food edited since then doesn't change the copy. Copying
 * doesn't count as "using" a food (useCount/lastUsedAt stay put). Returns the new entries.
 */
export async function copyEntries({ from, to, meal }: CopyEntriesOptions): Promise<LogEntry[]> {
  if (!isValidDateKey(to)) throw new RangeError(`Invalid date: ${to}`);
  return db.transaction('rw', db.logEntries, async () => {
    const source = (await listEntriesForDate(from)).filter((e) => !meal || e.meal === meal);
    const copies = source.map((e): LogEntry => {
      const now = timestamp();
      const copy: LogEntry = { ...e, id: newId(), date: to, createdAt: now, updatedAt: now };
      assertEntry(copy);
      return copy;
    });
    await db.logEntries.bulkAdd(copies);
    return copies;
  });
}

// ---- foods ----

export interface FoodInput {
  name: string;
  /** Per serving. */
  calories: number;
  /** Blank → none. */
  servingLabel?: string;
  favorite?: boolean;
}

function cleanText(text: string | undefined, max: number): string {
  return (text ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function assertFood(food: Food): void {
  if (!food.name) throw new RangeError('A food needs a name');
  if (!isValidCalories(food.calories))
    throw new RangeError(`Calories out of range: ${food.calories}`);
}

/** Apply a FoodInput's fields to a food (trimming text, dropping an empty serving label). */
function withInput(food: Food, input: Partial<FoodInput>): Food {
  const next = { ...food };
  if (input.name !== undefined) next.name = cleanText(input.name, NAME_MAX);
  if (input.calories !== undefined) next.calories = input.calories;
  if (input.favorite !== undefined) next.favorite = input.favorite;
  if ('servingLabel' in input) {
    const label = cleanText(input.servingLabel, SERVING_LABEL_MAX);
    if (label) next.servingLabel = label;
    else delete next.servingLabel;
  }
  return next;
}

export async function createFood(input: FoodInput): Promise<Food> {
  const now = timestamp();
  const food = withInput(
    {
      id: newId(),
      name: '',
      calories: 0,
      favorite: false,
      useCount: 0,
      createdAt: now,
      updatedAt: now,
      archived: false,
    },
    input,
  );
  assertFood(food);
  await db.foods.add(food);
  return food;
}

export async function getFood(id: string): Promise<Food | undefined> {
  return db.foods.get(id);
}

/** Edit a food. Past log entries keep their snapshot (the snapshot rule). */
export async function updateFood(id: string, patch: Partial<FoodInput>): Promise<Food> {
  return db.transaction('rw', db.foods, async () => {
    const current = await db.foods.get(id);
    if (!current) throw new Error(`No food ${id}`);
    const next = withInput({ ...current, updatedAt: timestamp() }, patch);
    assertFood(next);
    await db.foods.put(next);
    return next;
  });
}

async function setArchived(id: string, archived: boolean): Promise<Food> {
  return db.transaction('rw', db.foods, async () => {
    const current = await db.foods.get(id);
    if (!current) throw new Error(`No food ${id}`);
    const next = { ...current, archived, updatedAt: timestamp() };
    await db.foods.put(next);
    return next;
  });
}

/** Soft delete: the food leaves the lists but its logged entries are untouched. */
export function archiveFood(id: string): Promise<Food> {
  return setArchived(id, true);
}

export function unarchiveFood(id: string): Promise<Food> {
  return setArchived(id, false);
}

/** Foods sorted by name. Archived ones only with `archived: true` (then only those). */
export async function listFoods({ archived = false } = {}): Promise<Food[]> {
  const foods = await db.foods.toArray();
  return foods
    .filter((f) => f.archived === archived)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export function foodToLoggable(food: Food): Loggable {
  const item: Loggable = {
    kind: 'food',
    id: food.id,
    name: food.name,
    calories: food.calories,
    favorite: food.favorite,
    useCount: food.useCount,
  };
  if (food.servingLabel) item.servingLabel = food.servingLabel;
  if (food.lastUsedAt) item.lastUsedAt = food.lastUsedAt;
  return item;
}

/** Everything the Add sheet can log in one tap: foods and recipes. Archived items are out. */
export async function listLoggables(): Promise<Loggable[]> {
  const [foods, recipes] = await Promise.all([listFoods(), listRecipes()]);
  return [...foods.map(foodToLoggable), ...recipes.map(recipeToLoggable)];
}

export interface LogItemOptions {
  date: DateKey;
  /** Servings; defaults to 1. */
  quantity?: number;
  meal?: Meal;
}

/** What logging changed, so Undo can put it all back (see undoLog). */
export interface LogResult {
  entry: LogEntry;
  /** The food's (or recipe's) use stats before this log. */
  previous: { useCount: number; lastUsedAt?: string };
}

/**
 * Log a saved food: snapshots its name and calories into a new entry, and bumps the food's
 * useCount and lastUsedAt (for the Add sheet's Recent / most-used order).
 */
export async function logFood(foodId: string, options: LogItemOptions): Promise<LogResult> {
  return db.transaction('rw', db.foods, db.logEntries, async () => {
    const food = await db.foods.get(foodId);
    if (!food) throw new Error(`No food ${foodId}`);
    const entry = await addLogEntry({
      date: options.date,
      quantity: options.quantity ?? 1,
      meal: options.meal,
      name: food.name,
      caloriesPerUnit: food.calories,
      sourceType: 'food',
      sourceId: food.id,
    });
    const previous: LogResult['previous'] = { useCount: food.useCount };
    if (food.lastUsedAt) previous.lastUsedAt = food.lastUsedAt;
    await db.foods.put({ ...food, useCount: food.useCount + 1, lastUsedAt: entry.createdAt });
    return { entry, previous };
  });
}

/** Log any Add-sheet item: a food or a recipe serving. */
export function logLoggable(item: Loggable, options: LogItemOptions): Promise<LogResult> {
  return item.kind === 'recipe' ? logRecipe(item.id, options) : logFood(item.id, options);
}

/**
 * Undo a log: delete the entry and, if nothing else has used the food (or recipe) since, put its
 * use stats back so a mistaken tap doesn't reorder Recent.
 */
export async function undoLog({ entry, previous }: LogResult): Promise<void> {
  await db.transaction('rw', db.foods, db.recipes, db.logEntries, async () => {
    await db.logEntries.delete(entry.id);
    if (!entry.sourceId) return;
    if (entry.sourceType === 'food') {
      const food = await db.foods.get(entry.sourceId);
      if (food?.lastUsedAt === entry.createdAt) await db.foods.put(withUseStats(food, previous));
    } else if (entry.sourceType === 'recipe') {
      const recipe = await db.recipes.get(entry.sourceId);
      if (recipe?.lastUsedAt === entry.createdAt) {
        await db.recipes.put(withUseStats(recipe, previous));
      }
    }
  });
}

function withUseStats<T extends Food | Recipe>(item: T, stats: LogResult['previous']): T {
  const next: T = { ...item, useCount: stats.useCount };
  if (stats.lastUsedAt) next.lastUsedAt = stats.lastUsedAt;
  else delete next.lastUsedAt;
  return next;
}

// ---- recipes ----

export interface IngredientInput {
  /** The saved food it came from (its name and calories are copied in when added). */
  foodId?: string;
  name: string;
  /** Calories per one unit. */
  calories: number;
  /** How many units go in. */
  quantity: number;
}

export interface RecipeInput {
  name: string;
  ingredients: IngredientInput[];
  /** How many servings the batch makes. */
  servings: number;
  /** Blank → none. */
  servingLabel?: string;
  /** Blank → none. */
  notes?: string;
  favorite?: boolean;
}

function cleanNotes(text: string | undefined): string {
  return (text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, NOTES_MAX);
}

function cleanIngredient(input: IngredientInput): RecipeIngredient {
  const ingredient: RecipeIngredient = {
    name: cleanText(input.name, NAME_MAX),
    calories: input.calories,
    quantity: input.quantity,
  };
  if (input.foodId) ingredient.foodId = input.foodId;
  return ingredient;
}

function assertRecipe(recipe: Recipe): void {
  if (!recipe.name) throw new RangeError('A recipe needs a name');
  if (!isValidQuantity(recipe.servings)) {
    throw new RangeError(`Invalid servings: ${recipe.servings}`);
  }
  for (const i of recipe.ingredients) {
    if (!i.name) throw new RangeError('An ingredient needs a name');
    if (!isValidCalories(i.calories)) throw new RangeError(`Calories out of range: ${i.calories}`);
    if (!isValidQuantity(i.quantity)) throw new RangeError(`Invalid quantity: ${i.quantity}`);
  }
  if (!isValidCalories(recipePerServing(recipe.ingredients, recipe.servings))) {
    throw new RangeError('One serving is over 10,000 calories');
  }
}

/** Apply a RecipeInput's fields to a recipe (trimming text, dropping empty optional fields). */
function withRecipeInput(recipe: Recipe, input: Partial<RecipeInput>): Recipe {
  const next = { ...recipe };
  if (input.name !== undefined) next.name = cleanText(input.name, NAME_MAX);
  if (input.servings !== undefined) next.servings = input.servings;
  if (input.favorite !== undefined) next.favorite = input.favorite;
  if (input.ingredients !== undefined) next.ingredients = input.ingredients.map(cleanIngredient);
  if ('servingLabel' in input) {
    const label = cleanText(input.servingLabel, SERVING_LABEL_MAX);
    if (label) next.servingLabel = label;
    else delete next.servingLabel;
  }
  if ('notes' in input) {
    const notes = cleanNotes(input.notes);
    if (notes) next.notes = notes;
    else delete next.notes;
  }
  return next;
}

export async function createRecipe(input: RecipeInput): Promise<Recipe> {
  const now = timestamp();
  const recipe = withRecipeInput(
    {
      id: newId(),
      name: '',
      ingredients: [],
      servings: 1,
      favorite: false,
      useCount: 0,
      createdAt: now,
      updatedAt: now,
      archived: false,
    },
    input,
  );
  assertRecipe(recipe);
  await db.recipes.add(recipe);
  return recipe;
}

export async function getRecipe(id: string): Promise<Recipe | undefined> {
  return db.recipes.get(id);
}

/** Edit a recipe. Past log entries keep their snapshot (the snapshot rule). */
export async function updateRecipe(id: string, patch: Partial<RecipeInput>): Promise<Recipe> {
  return db.transaction('rw', db.recipes, async () => {
    const current = await db.recipes.get(id);
    if (!current) throw new Error(`No recipe ${id}`);
    const next = withRecipeInput({ ...current, updatedAt: timestamp() }, patch);
    assertRecipe(next);
    await db.recipes.put(next);
    return next;
  });
}

async function setRecipeArchived(id: string, archived: boolean): Promise<Recipe> {
  return db.transaction('rw', db.recipes, async () => {
    const current = await db.recipes.get(id);
    if (!current) throw new Error(`No recipe ${id}`);
    const next = { ...current, archived, updatedAt: timestamp() };
    await db.recipes.put(next);
    return next;
  });
}

/** Soft delete: the recipe leaves the lists but its logged entries are untouched. */
export function archiveRecipe(id: string): Promise<Recipe> {
  return setRecipeArchived(id, true);
}

export function unarchiveRecipe(id: string): Promise<Recipe> {
  return setRecipeArchived(id, false);
}

/** Recipes sorted by name. Archived ones only with `archived: true` (then only those). */
export async function listRecipes({ archived = false } = {}): Promise<Recipe[]> {
  const recipes = await db.recipes.toArray();
  return recipes
    .filter((r) => r.archived === archived)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** "Turkey chili" → "Turkey chili (copy)", then "(copy 2)", "(copy 3)"… if those are taken. */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  const fit = (suffix: string) => `${base.slice(0, NAME_MAX - suffix.length)}${suffix}`;
  let candidate = fit(' (copy)');
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = fit(` (copy ${n})`);
  return candidate;
}

/**
 * Copy a recipe for a variation: same ingredients, servings, label and notes under a new name
 * ("… (copy)"). The copy starts fresh: not a favorite, never used, not archived.
 */
export async function duplicateRecipe(id: string): Promise<Recipe> {
  return db.transaction('rw', db.recipes, async () => {
    const source = await db.recipes.get(id);
    if (!source) throw new Error(`No recipe ${id}`);
    const taken = new Set((await db.recipes.toArray()).map((r) => r.name.toLowerCase()));
    const now = timestamp();
    const copy: Recipe = {
      ...source,
      id: newId(),
      name: copyName(source.name, taken),
      ingredients: source.ingredients.map((i) => ({ ...i })),
      favorite: false,
      useCount: 0,
      createdAt: now,
      updatedAt: now,
      archived: false,
    };
    delete copy.lastUsedAt;
    assertRecipe(copy);
    await db.recipes.add(copy);
    return copy;
  });
}

export function recipeToLoggable(recipe: Recipe): Loggable {
  const item: Loggable = {
    kind: 'recipe',
    id: recipe.id,
    name: recipe.name,
    calories: recipePerServing(recipe.ingredients, recipe.servings),
    favorite: recipe.favorite,
    useCount: recipe.useCount,
  };
  if (recipe.servingLabel) item.servingLabel = recipe.servingLabel;
  if (recipe.lastUsedAt) item.lastUsedAt = recipe.lastUsedAt;
  return item;
}

/**
 * Log servings of a recipe: snapshots its name and per-serving calories into a new
 * `sourceType: 'recipe'` entry, and bumps the recipe's useCount and lastUsedAt.
 */
export async function logRecipe(recipeId: string, options: LogItemOptions): Promise<LogResult> {
  return db.transaction('rw', db.recipes, db.logEntries, async () => {
    const recipe = await db.recipes.get(recipeId);
    if (!recipe) throw new Error(`No recipe ${recipeId}`);
    const entry = await addLogEntry({
      date: options.date,
      quantity: options.quantity ?? 1,
      meal: options.meal,
      name: recipe.name,
      caloriesPerUnit: recipePerServing(recipe.ingredients, recipe.servings),
      sourceType: 'recipe',
      sourceId: recipe.id,
    });
    const previous: LogResult['previous'] = { useCount: recipe.useCount };
    if (recipe.lastUsedAt) previous.lastUsedAt = recipe.lastUsedAt;
    await db.recipes.put({ ...recipe, useCount: recipe.useCount + 1, lastUsedAt: entry.createdAt });
    return { entry, previous };
  });
}

// ---- weights ----
//
// One weigh-in per local day: `weights` has a unique `&date` index, so every write looks the date
// up first and overwrites that row instead of adding a second one (which would throw).

function cleanNote(note: string | undefined): string | undefined {
  const trimmed = (note ?? '').trim().replace(/\s+/g, ' ');
  return trimmed ? trimmed.slice(0, WEIGHT_NOTE_MAX) : undefined;
}

function assertWeight(entry: WeightEntry): void {
  if (!isValidDateKey(entry.date)) throw new RangeError(`Invalid date: ${entry.date}`);
  if (!isValidWeight(entry.weightLb))
    throw new RangeError(`Weight out of range: ${entry.weightLb}`);
}

export interface WeightInput {
  date: DateKey;
  /** Pounds; rounded to 0.1 when stored. */
  weightLb: number;
  /** Present = set it (blank clears it). Absent = keep the day's existing note. */
  note?: string;
}

export interface WeightSaveResult {
  entry: WeightEntry;
  /** The row this save overwrote (same date), for Undo. */
  previous?: WeightEntry;
}

export async function getWeightForDate(date: DateKey): Promise<WeightEntry | undefined> {
  return db.weights.where('date').equals(date).first();
}

/**
 * Save the weigh-in for `input.date`: creates it, or overwrites that day's entry (same id and
 * createdAt) if there is one. Returns the previous row so the caller can offer Undo.
 */
export async function upsertWeight(input: WeightInput): Promise<WeightSaveResult> {
  return db.transaction('rw', db.weights, async () => {
    const previous = await getWeightForDate(input.date);
    const now = timestamp();
    const entry: WeightEntry = previous
      ? { ...previous, weightLb: roundWeight(input.weightLb), updatedAt: now }
      : {
          id: newId(),
          date: input.date,
          weightLb: roundWeight(input.weightLb),
          createdAt: now,
          updatedAt: now,
        };
    if ('note' in input) {
      const note = cleanNote(input.note);
      if (note) entry.note = note;
      else delete entry.note;
    }
    assertWeight(entry);
    await db.weights.put(entry);
    return previous ? { entry, previous } : { entry };
  });
}

/** Undo an upsertWeight: put the overwritten row back, or remove the new one. */
export async function undoWeightSave({ entry, previous }: WeightSaveResult): Promise<void> {
  await db.transaction('rw', db.weights, async () => {
    if (previous) await db.weights.put(previous);
    else await db.weights.delete(entry.id);
  });
}

export type WeightPatch = Partial<Pick<WeightEntry, 'weightLb' | 'note'>>;

/** Edit a weigh-in's weight and/or note (the date stays). `note: ''` or undefined clears it. */
export async function updateWeight(id: string, patch: WeightPatch): Promise<WeightEntry> {
  return db.transaction('rw', db.weights, async () => {
    const current = await db.weights.get(id);
    if (!current) throw new Error(`No weight entry ${id}`);
    const next: WeightEntry = { ...current, updatedAt: timestamp() };
    if (patch.weightLb !== undefined) next.weightLb = roundWeight(patch.weightLb);
    if ('note' in patch) {
      const note = cleanNote(patch.note);
      if (note) next.note = note;
      else delete next.note;
    }
    assertWeight(next);
    await db.weights.put(next);
    return next;
  });
}

/** Hard-delete a weigh-in. Returns it so the caller can offer Undo (see restoreWeight). */
export async function deleteWeight(id: string): Promise<WeightEntry | undefined> {
  return db.transaction('rw', db.weights, async () => {
    const entry = await db.weights.get(id);
    if (entry) await db.weights.delete(id);
    return entry;
  });
}

/**
 * Put a deleted weigh-in back exactly as it was. If that day has been weighed again since, the
 * newer entry wins and this returns false (it never overwrites newer data).
 */
export async function restoreWeight(entry: WeightEntry): Promise<boolean> {
  assertWeight(entry);
  return db.transaction('rw', db.weights, async () => {
    const sameDay = await getWeightForDate(entry.date);
    if (sameDay && sameDay.id !== entry.id) return false;
    await db.weights.put(entry);
    return true;
  });
}

/** Every weigh-in, oldest first. */
export async function listWeights(): Promise<WeightEntry[]> {
  return db.weights.orderBy('date').toArray();
}

/** Weigh-ins from `from` to `to` (inclusive), oldest first, from one `date`-index range query. */
export async function listWeightsBetween(from: DateKey, to: DateKey): Promise<WeightEntry[]> {
  if (!isValidDateKey(from) || !isValidDateKey(to)) {
    throw new RangeError(`Invalid date range: ${from} – ${to}`);
  }
  if (from > to) return [];
  return db.weights.where('date').between(from, to, true, true).toArray();
}

/** The most recent weigh-in by date, if any. */
export async function getLatestWeight(): Promise<WeightEntry | undefined> {
  return db.weights.orderBy('date').last();
}

// ---- everything ----

/** Delete every row in every table ("Delete all data"; tests). The app returns to first run. */
export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
}

/** Every row of every table, read in one transaction (for a backup). Rows come in id order. */
export async function exportAllData(): Promise<BackupData> {
  return db.transaction(
    'r',
    [db.foods, db.recipes, db.logEntries, db.weights, db.settings],
    async () => {
      const [foods, recipes, logEntries, weights, settings] = await Promise.all([
        db.foods.toArray(),
        db.recipes.toArray(),
        db.logEntries.toArray(),
        db.weights.toArray(),
        db.settings.get('singleton'),
      ]);
      const data: BackupData = { foods, recipes, logEntries, weights };
      if (settings) data.settings = settings;
      return data;
    },
  );
}

/** Record a finished export (Settings shows it; the Today reminder goes away). */
export async function markBackedUp(at: string): Promise<void> {
  await saveSettings({ lastBackupAt: at, backupNudgeSnoozedUntil: undefined });
}

/** "Not now" on the Today backup reminder: hide it until `until` (a local day). */
export async function snoozeBackupNudge(until: DateKey): Promise<void> {
  await saveSettings({ backupNudgeSnoozedUntil: until });
}

export type ImportMode = 'replace' | 'merge';

export interface ImportResult {
  mode: ImportMode;
  /** Merge only: what changed. */
  stats?: MergeStats;
}

/** Write whole tables in the current transaction (they were just cleared). */
async function writeAll(data: BackupData): Promise<void> {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.foods.bulkAdd(data.foods);
  await db.recipes.bulkAdd(data.recipes);
  await db.logEntries.bulkAdd(data.logEntries);
  await db.weights.bulkAdd(data.weights);
  if (data.settings) await db.settings.put({ ...data.settings, schemaVersion: SCHEMA_VERSION });
}

/**
 * Restore a parsed backup (see src/lib/backup.ts) in ONE transaction: if anything fails,
 * nothing changes.
 * - 'replace': this phone's data is swapped for the file's. If the file has no settings, this
 *   phone's settings are kept.
 * - 'merge': mergeBackupData's rules (newer wins by id; weigh-ins by date; settings kept).
 */
export async function importBackup(file: BackupFile, mode: ImportMode): Promise<ImportResult> {
  return db.transaction('rw', db.tables, async () => {
    if (mode === 'replace') {
      const data: BackupData = { ...file.data };
      if (!data.settings) {
        const current = await db.settings.get('singleton');
        if (current) data.settings = current;
      }
      await writeAll(data);
      return { mode };
    }
    const current = await exportAllData();
    const { data, stats } = mergeBackupData(current, file.data);
    await writeAll(data);
    return { mode, stats };
  });
}

/** How much is stored (the backup reminder only shows when there's something to lose). */
export async function getDataSummary(): Promise<BackupSummary> {
  return db.transaction('r', [db.foods, db.recipes, db.logEntries, db.weights], async () => {
    const [foods, recipes, logEntries, weights, dates] = await Promise.all([
      db.foods.count(),
      db.recipes.count(),
      db.logEntries.count(),
      db.weights.count(),
      db.logEntries.orderBy('date').uniqueKeys(),
    ]);
    return { foods, recipes, logEntries, weights, logDays: dates.length };
  });
}

// ---- mascot (M6b) ----

/** Everything Bean's mood needs (src/mascot/moods.ts `selectMood`), read in one go. */
export interface MascotSnapshot {
  today: DayLog;
  yesterday: DayLog;
  /** Every date with at least one entry, oldest first. */
  loggedDates: DateKey[];
  /** Every weigh-in, oldest first. */
  weights: WeightEntry[];
}

function dayLog(entries: LogEntry[]): DayLog {
  const log: DayLog = { total: dayTotal(entries), count: entries.length };
  for (const e of entries) {
    if (!log.lastEntryAt || e.createdAt > log.lastEntryAt) log.lastEntryAt = e.createdAt;
  }
  return log;
}

export async function getMascotSnapshot(today: DateKey): Promise<MascotSnapshot> {
  if (!isValidDateKey(today)) throw new RangeError(`Invalid date: ${today}`);
  const [todayEntries, yesterdayEntries, dates, weights] = await Promise.all([
    listEntriesForDate(today),
    listEntriesForDate(addDays(today, -1)),
    // Distinct dates straight from the `date` index (no entries are loaded).
    db.logEntries.orderBy('date').uniqueKeys(),
    listWeights(),
  ]);
  return {
    today: dayLog(todayEntries),
    yesterday: dayLog(yesterdayEntries),
    loggedDates: dates as DateKey[],
    weights,
  };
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

/** Live per-day totals for a date range (see getDayTotals). */
export function useDayTotals(from: DateKey, to: DateKey): Map<DateKey, number> | undefined {
  return useLive(() => getDayTotals(from, to), [from, to]).data;
}

export function useFoods(archived = false): Food[] | undefined {
  return useLive(() => listFoods({ archived }), [archived]).data;
}

export function useRecipes(archived = false): Recipe[] | undefined {
  return useLive(() => listRecipes({ archived }), [archived]).data;
}

export function useLoggables(): Loggable[] | undefined {
  return useLive(listLoggables, []).data;
}

/** Live counts of everything stored (see getDataSummary). */
export function useDataSummary(): BackupSummary | undefined {
  return useLive(getDataSummary, []).data;
}

/** Every weigh-in, oldest first (live). */
export function useWeights(): WeightEntry[] | undefined {
  return useLive(listWeights, []).data;
}

/** Live mascot inputs for `today` (see getMascotSnapshot). */
export function useMascotSnapshot(today: DateKey): MascotSnapshot | undefined {
  return useLive(() => getMascotSnapshot(today), [today]).data;
}
