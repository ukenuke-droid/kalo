import { MEALS, type Meal } from '../db/model';

export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
};

/** Options for a meal picker, in day order. */
export const MEAL_OPTIONS: readonly { value: Meal; label: string }[] = MEALS.map((meal) => ({
  value: meal,
  label: MEAL_LABELS[meal],
}));

export function isMeal(value: unknown): value is Meal {
  return typeof value === 'string' && (MEALS as readonly string[]).includes(value);
}

/** A sensible preselected meal for the time of day, so adding usually needs no meal tap. */
export function mealForTime(now: Date = new Date()): Meal {
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes >= 4 * 60 && minutes < 11 * 60) return 'breakfast';
  if (minutes >= 11 * 60 && minutes < 15 * 60) return 'lunch';
  if (minutes >= 17 * 60 && minutes < 21 * 60) return 'dinner';
  return 'snack';
}
