// Input parsing + validation (PROJECT.md §6). Forms show the messages inline; the repo uses the
// same checks to refuse bad data.

export const LIMITS = {
  /** Calories for one entry (and per serving). */
  caloriesMax: 10_000,
  goalMin: 500,
  goalMax: 10_000,
  /** Body weight in lb (§6). */
  weightMin: 50,
  weightMax: 700,
} as const;

export type FieldResult = { ok: true; value: number } | { ok: false; error: string };

const THOUSANDS_RE = /^\d{1,3}(,\d{3})+(\.\d+)?$/;

/**
 * Parse a number the way people type it: "250", " 1,200 ", ".5", "0,5" (decimal comma).
 * Returns null for blank or unreadable input.
 */
export function parseNumber(raw: string): number | null {
  let text = raw.trim().replace(/\s+/g, '');
  if (!text) return null;
  if (THOUSANDS_RE.test(text)) text = text.replace(/,/g, '');
  else text = text.replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function isValidCalories(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= LIMITS.caloriesMax;
}

export function isValidQuantity(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function isValidGoal(value: number): boolean {
  return Number.isFinite(value) && value >= LIMITS.goalMin && value <= LIMITS.goalMax;
}

const NOT_A_NUMBER = 'Use numbers only, like 250.';

export function checkCalories(raw: string): FieldResult {
  const value = parseNumber(raw);
  if (raw.trim() === '') return { ok: false, error: 'Enter the calories.' };
  if (value === null) return { ok: false, error: NOT_A_NUMBER };
  if (!isValidCalories(value)) return { ok: false, error: 'Calories go from 0 to 10,000.' };
  return { ok: true, value };
}

export function checkQuantity(raw: string): FieldResult {
  const value = parseNumber(raw);
  if (raw.trim() === '') return { ok: false, error: 'Enter how many servings.' };
  if (value === null) return { ok: false, error: 'Use numbers only, like 1 or 0.5.' };
  if (!isValidQuantity(value)) return { ok: false, error: 'Servings need to be more than 0.' };
  return { ok: true, value };
}

export function checkGoal(raw: string): FieldResult {
  const value = parseNumber(raw);
  if (raw.trim() === '') return { ok: false, error: 'Enter a daily goal.' };
  if (value === null) return { ok: false, error: NOT_A_NUMBER };
  if (!isValidGoal(value)) return { ok: false, error: 'Pick a goal from 500 to 10,000.' };
  return { ok: true, value: Math.round(value) };
}

/** Message when caloriesPerUnit × quantity is more than one entry allows; otherwise null. */
export function entryTotalError(caloriesPerUnit: number, quantity: number): string | null {
  return Math.round(caloriesPerUnit * quantity) > LIMITS.caloriesMax
    ? 'Keep one entry at 10,000 calories or less.'
    : null;
}

/** Longest food name / serving label we store (TextField's maxLength matches). */
export const NAME_MAX = 120;
export const SERVING_LABEL_MAX = 40;

export type TextResult = { ok: true; value: string } | { ok: false; error: string };

/** A saved food needs a name (a quick entry doesn't). */
export function checkFoodName(raw: string): TextResult {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value) return { ok: false, error: 'Give the food a name.' };
  if (value.length > NAME_MAX) return { ok: false, error: 'Keep the name a bit shorter.' };
  return { ok: true, value };
}

/** A recipe needs a name. */
export function checkRecipeName(raw: string): TextResult {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value) return { ok: false, error: 'Give the recipe a name.' };
  if (value.length > NAME_MAX) return { ok: false, error: 'Keep the name a bit shorter.' };
  return { ok: true, value };
}

/** An ad-hoc recipe ingredient needs a name. */
export function checkIngredientName(raw: string): TextResult {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value) return { ok: false, error: 'Name the ingredient.' };
  if (value.length > NAME_MAX) return { ok: false, error: 'Keep the name a bit shorter.' };
  return { ok: true, value };
}

/** How many servings a recipe batch makes: more than 0 (fractions are fine). */
export function checkBatchServings(raw: string): FieldResult {
  const value = parseNumber(raw);
  if (raw.trim() === '') return { ok: false, error: 'Enter how many servings it makes.' };
  if (value === null) return { ok: false, error: 'Use numbers only, like 4 or 2.5.' };
  if (!isValidQuantity(value)) return { ok: false, error: 'Servings need to be more than 0.' };
  return { ok: true, value };
}

/** How much of an ingredient goes in: more than 0. */
export function checkIngredientQuantity(raw: string): FieldResult {
  const value = parseNumber(raw);
  if (raw.trim() === '') return { ok: false, error: 'Enter how much goes in.' };
  if (value === null) return { ok: false, error: 'Use numbers only, like 1 or 2.5.' };
  if (!isValidQuantity(value)) return { ok: false, error: 'The amount needs to be more than 0.' };
  return { ok: true, value };
}

/** Message when one serving of a recipe is more than one entry allows; otherwise null. */
export function perServingError(perServing: number): string | null {
  return perServing > LIMITS.caloriesMax
    ? 'One serving is over 10,000 calories. Split the batch into more servings.'
    : null;
}

/** Longest recipe note we store. */
export const NOTES_MAX = 2000;

// ---- weight ----

/** Longest note on a weigh-in. */
export const WEIGHT_NOTE_MAX = 120;

/** Weights are stored to 0.1 lb (what bathroom scales show). */
export function roundWeight(value: number): number {
  return Math.round(value * 10) / 10;
}

export function isValidWeight(value: number): boolean {
  return Number.isFinite(value) && value >= LIMITS.weightMin && value <= LIMITS.weightMax;
}

const WEIGHT_RANGE_MSG = 'Weight goes from 50 to 700 lb.';

/** A weigh-in: required, 50–700 lb, rounded to 0.1. */
export function checkWeight(raw: string): FieldResult {
  const value = parseNumber(raw);
  if (raw.trim() === '') return { ok: false, error: 'Enter your weight.' };
  if (value === null) return { ok: false, error: 'Use numbers only, like 182.4.' };
  const rounded = roundWeight(value);
  if (!isValidWeight(rounded)) return { ok: false, error: WEIGHT_RANGE_MSG };
  return { ok: true, value: rounded };
}

export type OptionalFieldResult = { ok: true; value: number | null } | { ok: false; error: string };

/** The optional goal weight: blank clears it (null); otherwise the same rules as a weigh-in. */
export function checkGoalWeight(raw: string): OptionalFieldResult {
  if (raw.trim() === '') return { ok: true, value: null };
  const value = parseNumber(raw);
  if (value === null) return { ok: false, error: 'Use numbers only, like 170.' };
  const rounded = roundWeight(value);
  if (!isValidWeight(rounded)) return { ok: false, error: WEIGHT_RANGE_MSG };
  return { ok: true, value: rounded };
}
