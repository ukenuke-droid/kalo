// Data model (PROJECT.md §4). Plain types and constants only — no Dexie here, so screens can
// import these freely.
import type { DateKey } from '../lib/dates';

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Meal = (typeof MEALS)[number];

/** Reusable single food item. */
export interface Food {
  id: string;
  name: string;
  /** Per serving. */
  calories: number;
  /** "1 cup", "170 g" — free text, display only. */
  servingLabel?: string;
  favorite: boolean;
  useCount: number;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
  /** Soft delete, so history stays intact. */
  archived: boolean;
}

export interface RecipeIngredient {
  /** Link to a saved Food, or an ad-hoc ingredient (name + calories only). */
  foodId?: string;
  name: string;
  /** Calories per one unit of this ingredient. */
  calories: number;
  /** Multiplier, e.g. 2.5 servings of that food. */
  quantity: number;
}

/** Reusable recipe. Total = Σ(calories × quantity); per serving = total / servings. */
export interface Recipe {
  id: string;
  name: string;
  ingredients: RecipeIngredient[];
  /** How many servings the whole batch makes. */
  servings: number;
  servingLabel?: string;
  notes?: string;
  favorite: boolean;
  useCount: number;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
}

/**
 * One logged entry. `name` and `caloriesPerUnit` are SNAPSHOTS taken at log time: editing or
 * archiving the Food/Recipe later never changes past logs.
 */
export interface LogEntry {
  id: string;
  /** Local day. */
  date: DateKey;
  meal?: Meal;
  sourceType: 'quick' | 'food' | 'recipe';
  /** Food/Recipe id when sourceType isn't 'quick'. */
  sourceId?: string;
  name: string;
  caloriesPerUnit: number;
  /** Servings eaten, e.g. 1, 0.5, 2. */
  quantity: number;
  createdAt: string;
  updatedAt: string;
}

export interface WeightEntry {
  id: string;
  /** Local day; one entry per date (upsert). */
  date: DateKey;
  /** Pounds, rounded to 0.1. */
  weightLb: number;
  note?: string;
  createdAt: string;
  /** Last change (M5; not in the original §4 model, so optional). Not indexed. */
  updatedAt?: string;
}

export interface Settings {
  id: 'singleton';
  dailyCalorieGoal: number;
  goalWeightLb?: number;
  /** Group the Today log by meal. */
  showMeals: boolean;
  /** ISO timestamp of the last export that went through (M6). */
  lastBackupAt?: string;
  /** The Today backup reminder stays hidden until this local day (M6; not indexed). */
  backupNudgeSnoozedUntil?: DateKey;
  /** Show the mascot on Today (M6b). Absent = on. Not indexed. */
  mascotEnabled?: boolean;
  /** The mascot's name (M6b). Absent = MASCOT_DEFAULT_NAME. Trimmed, 1–MASCOT_NAME_MAX chars. */
  mascotName?: string;
  /** Quiet mode (M6b): animations only, no speech bubbles. Absent = off. */
  mascotQuiet?: boolean;
  schemaVersion: number;
}

export const MASCOT_DEFAULT_NAME = 'Bean';
export const MASCOT_NAME_MAX = 20;

/** The mascot settings with their defaults filled in. */
export function mascotPrefs(settings: Settings): {
  enabled: boolean;
  name: string;
  quiet: boolean;
} {
  return {
    enabled: settings.mascotEnabled !== false,
    name: settings.mascotName?.trim() || MASCOT_DEFAULT_NAME,
    quiet: settings.mascotQuiet === true,
  };
}

/** Name stored for a quick entry logged without one. */
export const QUICK_ADD_NAME = 'Quick add';

export const DEFAULT_DAILY_GOAL = 2000;

/** Current Dexie schema version (src/db/schema.ts). */
export const SCHEMA_VERSION = 1;

/** Settings used until the user saves their own (and the values first run starts from). */
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  id: 'singleton',
  dailyCalorieGoal: DEFAULT_DAILY_GOAL,
  // Off by default: one flat list and no meal to pick means fewer taps per entry.
  showMeals: false,
  schemaVersion: SCHEMA_VERSION,
});
