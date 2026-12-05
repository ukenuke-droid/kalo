// The weight trend: a 7-day moving average (PROJECT.md §5.4). Pure functions, no DB.
//
// Definition (also in PROGRESS.md, M5):
// - There's one trend point per weigh-in date, never on days without a weigh-in.
// - The trend on day D is the plain mean of every weigh-in dated D-6 … D (the trailing 7 calendar
//   days, D included). Missed days are simply absent from the window; nothing is filled in or
//   interpolated, so the trend only ever averages real numbers.
// - The first days of data, and days after a long gap, have fewer than 7 weigh-ins in the window,
//   so they average what exists (`count` says how many). After a gap of 7+ days the trend restarts
//   from the new weigh-in alone instead of dragging old numbers forward.
// - A window is calendar days, not "the last 7 entries": someone who weighs in twice a week gets
//   an average of that week, not of the last three and a half weeks.
import { diffDays, type DateKey } from './dates';

/** Calendar days in the moving-average window (D-6 … D). */
export const TREND_WINDOW_DAYS = 7;

export interface WeightPoint {
  date: DateKey;
  weightLb: number;
}

export interface TrendPoint {
  date: DateKey;
  /** Mean of the weigh-ins in the window ending on `date` (exact, not rounded). */
  trendLb: number;
  /** How many weigh-ins that mean is made of (1–7). */
  count: number;
}

/** Points sorted by date, one per date (the last one given wins if a date repeats). */
function byDate(points: readonly WeightPoint[]): WeightPoint[] {
  const map = new Map<DateKey, WeightPoint>();
  for (const p of points) map.set(p.date, p);
  return [...map.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The trend for every weigh-in date, oldest first. Input may be unsorted. */
export function movingAverage(
  points: readonly WeightPoint[],
  windowDays: number = TREND_WINDOW_DAYS,
): TrendPoint[] {
  const sorted = byDate(points);
  const result: TrendPoint[] = [];
  let start = 0;
  for (let i = 0; i < sorted.length; i++) {
    // Drop weigh-ins that fell out of the window (older than D-(window-1)).
    while (diffDays(sorted[start].date, sorted[i].date) >= windowDays) start++;
    // Sum afresh (at most 7 numbers) so no rounding error builds up over years of data.
    let sum = 0;
    for (let j = start; j <= i; j++) sum += sorted[j].weightLb;
    const count = i - start + 1;
    result.push({ date: sorted[i].date, trendLb: sum / count, count });
  }
  return result;
}
