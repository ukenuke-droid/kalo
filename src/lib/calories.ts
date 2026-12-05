// Calorie math. Stored numbers stay exact; whole calories are what the user sees.

/** Anything with a per-unit calorie snapshot and a quantity (a LogEntry, a recipe ingredient). */
export interface CalorieLine {
  caloriesPerUnit: number;
  quantity: number;
}

/** Calories for one logged entry: round(caloriesPerUnit × quantity). */
export function entryCalories(line: CalorieLine): number {
  return Math.round(line.caloriesPerUnit * line.quantity);
}

/** A day's total: the sum of each entry's rounded calories, so the rows always add up to it. */
export function dayTotal(lines: readonly CalorieLine[]): number {
  return lines.reduce((sum, line) => sum + entryCalories(line), 0);
}

export interface DaySummary {
  eaten: number;
  goal: number;
  /** Calories left before the goal; 0 once the goal is reached. */
  remaining: number;
  /** Calories past the goal; 0 while under it. */
  over: number;
  /** eaten / goal, clamped to 0–1 (for a progress ring). */
  progress: number;
}

export function summarizeDay(eaten: number, goal: number): DaySummary {
  return {
    eaten,
    goal,
    remaining: Math.max(0, goal - eaten),
    over: Math.max(0, eaten - goal),
    progress: goal > 0 ? Math.min(1, Math.max(0, eaten / goal)) : eaten > 0 ? 1 : 0,
  };
}

const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const qtyFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** Whole calories with thousands separators: 1240.6 → "1,241". */
export function formatCalories(calories: number): string {
  return intFmt.format(Math.round(calories));
}

/** A quantity with at most two decimals: 1 → "1", 0.5 → "0.5", 1/3 → "0.33". */
export function formatQuantity(quantity: number): string {
  return qtyFmt.format(quantity);
}

/** "1 serving", "0.5 servings", "2 servings". */
export function formatServings(quantity: number): string {
  return `${formatQuantity(quantity)} ${quantity === 1 ? 'serving' : 'servings'}`;
}

// ---- recipes ----

/** A recipe ingredient for the math: calories per unit × how many units. */
export interface IngredientLine {
  calories: number;
  quantity: number;
}

/** One ingredient's calories, exact (not rounded): calories × quantity. */
export function ingredientCalories(line: IngredientLine): number {
  return line.calories * line.quantity;
}

/** A recipe's whole batch, exact: Σ(calories × quantity). */
export function recipeTotal(ingredients: readonly IngredientLine[]): number {
  return ingredients.reduce((sum, line) => sum + ingredientCalories(line), 0);
}

/**
 * Calories in one serving, exact: batch total / servings. This is what a logged serving
 * snapshots (rounding happens only for display). 0 when servings isn't a positive number.
 */
export function recipePerServing(ingredients: readonly IngredientLine[], servings: number): number {
  if (!Number.isFinite(servings) || servings <= 0) return 0;
  return recipeTotal(ingredients) / servings;
}
