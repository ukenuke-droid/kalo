// Scaling helpers for the hand-rolled weight chart (components/WeightChart.tsx). Pure.
import {
  addMonths,
  diffDays,
  firstDayOfMonth,
  formatMonthDay,
  formatShortMonth,
  monthOf,
  addDays,
  type DateKey,
} from './dates';

/** A linear map from [d0, d1] onto [r0, r1]. A zero-width domain maps to the middle. */
export function linearScale(d0: number, d1: number, r0: number, r1: number) {
  if (d1 === d0) return () => (r0 + r1) / 2;
  const k = (r1 - r0) / (d1 - d0);
  return (v: number) => r0 + (v - d0) * k;
}

/** A "nice" step at least `rough`: 1, 2 or 5 × a power of ten (0.5, 1, 2, 5, 10, 20…). */
export function niceStep(rough: number): number {
  if (!(rough > 0) || !Number.isFinite(rough)) return 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  for (const m of [1, 2, 5, 10]) {
    if (m * power >= rough - 1e-9) return m * power;
  }
  return 10 * power;
}

export interface YAxis {
  min: number;
  max: number;
  /** Tick values from min to max, `step` apart. */
  ticks: number[];
  step: number;
}

/**
 * A y-axis for weights: padded so points don't touch the edges, at least `minSpan` lb tall (so a
 * steady week isn't magnified into big swings), with about `targetTicks` nice gridlines.
 */
export function yAxis(values: readonly number[], minSpan = 4, targetTicks = 4): YAxis {
  const finite = values.filter(Number.isFinite);
  let lo = finite.length ? Math.min(...finite) : 0;
  let hi = finite.length ? Math.max(...finite) : 0;
  if (hi - lo < minSpan) {
    const mid = (lo + hi) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;
  const step = niceStep((hi - lo) / targetTicks);
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let i = 0; min + i * step <= max + 1e-9; i++) {
    ticks.push(Math.round((min + i * step) * 1000) / 1000);
  }
  return { min: ticks[0], max: ticks.at(-1)!, ticks, step };
}

/**
 * Whether a goal weight belongs in the y-range. A goal far from the data would squash the line
 * flat, so it's drawn only when it's within the data's own span (or 5 lb) of the data.
 */
export function goalInView(goal: number, dataMin: number, dataMax: number): boolean {
  const margin = Math.max(dataMax - dataMin, 5);
  return goal >= dataMin - margin && goal <= dataMax + margin;
}

export interface TimeTick {
  date: DateKey;
  label: string;
}

const DAY_STEPS = [1, 2, 3, 7, 14];
const MONTH_STEPS = [1, 2, 3, 6, 12];

/**
 * X-axis labels for `from`…`to` (at most `maxTicks`). Up to ~2 months: days counted back from
 * `to` ("Nov 8"), so the newest day is always labeled. Longer: month starts ("Oct"; January
 * shows the year, "2027"), every 1/2/3/6/12 months, aligned to the calendar (Jan, Apr, Jul, Oct).
 */
export function timeTicks(from: DateKey, to: DateKey, maxTicks = 5): TimeTick[] {
  const span = diffDays(from, to);
  if (span < 0) return [];
  if (span <= 62) {
    const step = DAY_STEPS.find((s) => Math.floor(span / s) + 1 <= maxTicks) ?? 28;
    const ticks: TimeTick[] = [];
    for (let d = to; d >= from; d = addDays(d, -step)) {
      ticks.unshift({ date: d, label: formatMonthDay(d) });
    }
    return ticks;
  }
  const months: DateKey[] = [];
  // Month starts after `from` (a label at the very left edge would be cut off).
  for (let m = addMonths(monthOf(from), 1); firstDayOfMonth(m) <= to; m = addMonths(m, 1)) {
    months.push(firstDayOfMonth(m));
  }
  const step = MONTH_STEPS.find(
    (s) => months.filter((d) => monthIndex(d) % s === 0).length <= maxTicks,
  );
  if (step === undefined) {
    // Many years: every n-th January, counted back from the newest.
    const januaries = months.filter((d) => monthIndex(d) === 0);
    const every = Math.ceil(januaries.length / maxTicks);
    return januaries
      .filter((_, i) => (januaries.length - 1 - i) % every === 0)
      .map((d) => ({ date: d, label: d.slice(0, 4) }));
  }
  return months
    .filter((d) => monthIndex(d) % step === 0)
    .map((d) => ({
      date: d,
      label: monthIndex(d) === 0 ? d.slice(0, 4) : formatShortMonth(monthOf(d)),
    }));
}

/** 0 = January … 11 = December. */
function monthIndex(date: DateKey): number {
  return Number(date.slice(5, 7)) - 1;
}
