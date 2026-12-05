// History calendar: the month grid, each day's goal status and weekly averages. Pure functions;
// all date math goes through dates.ts.
import {
  addDays,
  firstDayOfMonth,
  lastDayOfMonth,
  monthOf,
  parseDateKey,
  startOfWeek,
  type DateKey,
  type MonthKey,
} from './dates';

/** Weeks start on Sunday (the US calendar convention, and iOS Calendar's default there). */
export const WEEK_STARTS_ON = 0;

export interface CalendarDay {
  date: DateKey;
  /** False for the leading/trailing days that belong to the previous/next month. */
  inMonth: boolean;
}

/** Seven days, starting on WEEK_STARTS_ON. */
export type CalendarWeek = CalendarDay[];

/**
 * The weeks to draw for `month`: every week that contains at least one of its days (4–6 rows),
 * padded with the neighbouring months' days so each row is a full week.
 */
export function monthGrid(month: MonthKey, weekStartsOn = WEEK_STARTS_ON): CalendarWeek[] {
  const last = lastDayOfMonth(month);
  const weeks: CalendarWeek[] = [];
  let day = startOfWeek(firstDayOfMonth(month), weekStartsOn);
  // DateKeys compare correctly as strings.
  while (day <= last) {
    const week: CalendarWeek = [];
    for (let i = 0; i < 7; i++) {
      week.push({ date: day, inMonth: monthOf(day) === month });
      day = addDays(day, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

/** First and last day shown in a grid (for the totals query). */
export function gridRange(weeks: readonly CalendarWeek[]): { from: DateKey; to: DateKey } {
  return { from: weeks[0][0].date, to: weeks[weeks.length - 1][6].date };
}

const weekdayShortFmt = new Intl.DateTimeFormat('en-US', { weekday: 'narrow' });
const weekdayLongFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long' });

/** Column headings: [{ short: 'S', long: 'Sunday' }, …] starting on `weekStartsOn`. */
export function weekdayLabels(weekStartsOn = WEEK_STARTS_ON): { short: string; long: string }[] {
  // 2026-01-04 is a Sunday.
  return Array.from({ length: 7 }, (_, i) => {
    const date = parseDateKey(addDays('2026-01-04', weekStartsOn + i));
    return { short: weekdayShortFmt.format(date), long: weekdayLongFmt.format(date) };
  });
}

/**
 * How a day compares with the goal. `none`: nothing logged. `under`: at or under the goal.
 * `over`: past the goal (shown in the calm honey color, never as an alarm).
 */
export type DayStatus = 'none' | 'under' | 'over';

/** `total` is undefined for a day with no entries (a day logged at 0 cal still counts as logged). */
export function dayStatus(total: number | undefined, goal: number): DayStatus {
  if (total === undefined) return 'none';
  return total > goal ? 'over' : 'under';
}

export interface WeekAverage {
  from: DateKey;
  to: DateKey;
  /** Days in this week with at least one entry. */
  loggedDays: number;
  /** Mean calories per logged day (exact; round for display). Null when nothing was logged. */
  average: number | null;
}

/**
 * Average calories per **logged** day for each week row, so days without entries don't drag the
 * average down. A week that crosses into the previous/next month uses all seven of its days (the
 * same week shows the same average in both months).
 */
export function weeklyAverages(
  weeks: readonly CalendarWeek[],
  totals: ReadonlyMap<DateKey, number>,
): WeekAverage[] {
  return weeks.map((week) => {
    let sum = 0;
    let loggedDays = 0;
    for (const { date } of week) {
      const total = totals.get(date);
      if (total === undefined) continue;
      sum += total;
      loggedDays += 1;
    }
    return {
      from: week[0].date,
      to: week[6].date,
      loggedDays,
      average: loggedDays > 0 ? sum / loggedDays : null,
    };
  });
}
