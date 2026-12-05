// Weight tab logic: chart ranges, the stats row and number formatting. Pure, no DB.
import type { WeightEntry } from '../db/model';
import { addDays, type DateKey } from './dates';
import { movingAverage, type TrendPoint } from './trend';

export type WeightRange = '1M' | '3M' | '6M' | '1Y' | 'all';

export interface WeightRangeDef {
  value: WeightRange;
  /** Button text. */
  label: string;
  /** Calendar days back from today; null = everything. */
  days: number | null;
  /** "the last month", for sentences and labels. */
  phrase: string;
}

export const WEIGHT_RANGES: readonly WeightRangeDef[] = [
  { value: '1M', label: '1M', days: 30, phrase: 'the last month' },
  { value: '3M', label: '3M', days: 91, phrase: 'the last 3 months' },
  { value: '6M', label: '6M', days: 182, phrase: 'the last 6 months' },
  { value: '1Y', label: '1Y', days: 365, phrase: 'the last year' },
  { value: 'all', label: 'All', days: null, phrase: 'all time' },
];

export const DEFAULT_WEIGHT_RANGE: WeightRange = '3M';

export function rangeDef(range: WeightRange): WeightRangeDef {
  return WEIGHT_RANGES.find((r) => r.value === range)!;
}

/**
 * First day shown for a range: `days` before today (so 1M = the 30 days before today, plus
 * today). "All" starts at the first weigh-in (or today when there's none, or it's later).
 */
export function rangeStart(range: WeightRange, today: DateKey, firstDate?: DateKey): DateKey {
  const { days } = rangeDef(range);
  if (days !== null) return addDays(today, -days);
  return firstDate && firstDate < today ? firstDate : today;
}

/** Items dated from `from` to `to`, inclusive (keeps the input order). */
export function inDateRange<T extends { date: DateKey }>(
  items: readonly T[],
  from: DateKey,
  to: DateKey,
): T[] {
  return items.filter((item) => item.date >= from && item.date <= to);
}

export interface WeightStats {
  /** Latest trend point (all data, not only the range); null with no weigh-ins. */
  current: TrendPoint | null;
  /** True once there are 2+ weigh-ins: with one, "current" is just that weigh-in. */
  hasTrend: boolean;
  /**
   * Trend change across the range: the last trend point in the range minus the first one. Null
   * when the range holds fewer than two weigh-ins.
   */
  change: number | null;
  /** Date of the first trend point the change is measured from. */
  changeFrom: DateKey | null;
  /** Current trend minus the goal weight (positive = above the goal). Null without a goal. */
  toGoal: number | null;
}

/** Stats for the Weight tab. `entries` in any order; `trend` defaults to their moving average. */
export function weightStats(
  entries: readonly Pick<WeightEntry, 'date' | 'weightLb'>[],
  range: WeightRange,
  today: DateKey,
  goalLb?: number,
  trend: readonly TrendPoint[] = movingAverage(entries),
): WeightStats {
  const current = trend.at(-1) ?? null;
  const from = rangeStart(range, today, trend[0]?.date);
  const inRange = inDateRange(trend, from, today);
  const first = inRange[0];
  const last = inRange.at(-1);
  const hasChange = inRange.length >= 2 && first !== undefined && last !== undefined;
  return {
    current,
    hasTrend: trend.length >= 2,
    change: hasChange ? last.trendLb - first.trendLb : null,
    changeFrom: hasChange ? first.date : null,
    toGoal: current && goalLb !== undefined ? current.trendLb - goalLb : null,
  };
}

// ---- formatting ----

/** "182.4" — always one decimal. */
export function formatWeight(lb: number): string {
  return (Math.round(lb * 10) / 10).toFixed(1);
}

/** Text for an input field: "182.4", "180" (no trailing .0). */
export function weightInputText(lb: number): string {
  return String(Math.round(lb * 10) / 10);
}

export type Direction = 'up' | 'down' | 'flat';

/** Direction of a change, by its value rounded to 0.1 lb. */
export function changeDirection(delta: number): Direction {
  const rounded = Math.round(delta * 10) / 10;
  return rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
}

/** "−1.2", "+0.8", "0.0" (a real minus sign). */
export function formatChange(delta: number): string {
  const dir = changeDirection(delta);
  const abs = formatWeight(Math.abs(delta));
  return dir === 'up' ? `+${abs}` : dir === 'down' ? `−${abs}` : '0.0';
}

export const DIRECTION_ARROW: Record<Direction, string> = { up: '↑', down: '↓', flat: '→' };
