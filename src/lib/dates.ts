// Local calendar-day helpers. Every "which day is it" question in the app goes through here.
//
// A day is a local `YYYY-MM-DD` string (a DateKey): the user's own calendar day, which resets at
// local midnight. Never build one from `toISOString()` — that's the UTC day, which is wrong for
// most of the evening in the Americas.
//
// Day arithmetic works on calendar fields (year/month/day) at local noon, so DST changes (23- and
// 25-hour days) can never push a result onto the wrong day.

/** A local calendar day, `YYYY-MM-DD`. */
export type DateKey = string;

const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

/** The local calendar day that `date` falls on. */
export function toDateKey(date: Date): DateKey {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Today's local day. */
export function todayKey(now: Date = new Date()): DateKey {
  return toDateKey(now);
}

/** True for a well-formed key naming a real calendar day ("2026-02-30" is false). */
export function isValidDateKey(value: unknown): value is DateKey {
  if (typeof value !== 'string') return false;
  const m = KEY_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d, 12);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d;
}

/**
 * Local noon on the given day. Noon is never skipped or repeated by a DST change, so it's a safe
 * anchor for arithmetic and formatting. Throws on an invalid key.
 */
export function parseDateKey(key: DateKey): Date {
  if (!isValidDateKey(key)) throw new RangeError(`Invalid date key: ${String(key)}`);
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

/** The day `days` after `key` (negative goes back). */
export function addDays(key: DateKey, days: number): DateKey {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function diffDays(from: DateKey, to: DateKey): number {
  // Both are local noon; a DST change in between shifts the gap by at most an hour.
  return Math.round((parseDateKey(to).getTime() - parseDateKey(from).getTime()) / DAY_MS);
}

/** Milliseconds from `now` until the next local midnight (23 h or 25 h spans on DST days). */
export function msUntilNextDay(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

const weekdayDayFmt = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const dayYearFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** "Wed, Dec 3" — or "Dec 3, 2025" when the day isn't in `today`'s year. */
export function formatDate(key: DateKey, today: DateKey = todayKey()): string {
  const sameYear = key.slice(0, 4) === today.slice(0, 4);
  return (sameYear ? weekdayDayFmt : dayYearFmt).format(parseDateKey(key));
}

/** "Today", "Yesterday", "Tomorrow", otherwise the same as formatDate. */
export function formatDayLabel(key: DateKey, today: DateKey = todayKey()): string {
  switch (diffDays(today, key)) {
    case 0:
      return 'Today';
    case -1:
      return 'Yesterday';
    case 1:
      return 'Tomorrow';
    default:
      return formatDate(key, today);
  }
}

// ---- months & weeks ----

/** A calendar month, `YYYY-MM`. */
export type MonthKey = string;

const MONTH_RE = /^(\d{4})-(\d{2})$/;

/** True for a well-formed `YYYY-MM` with a month 01–12. */
export function isValidMonthKey(value: unknown): value is MonthKey {
  if (typeof value !== 'string') return false;
  const m = MONTH_RE.exec(value);
  if (!m) return false;
  const month = Number(m[2]);
  return Number(m[1]) >= 1 && month >= 1 && month <= 12;
}

/** The month a day falls in: "2026-12-05" → "2026-12". */
export function monthOf(key: DateKey): MonthKey {
  return key.slice(0, 7);
}

/** The month `months` after `month` (negative goes back), across year boundaries. */
export function addMonths(month: MonthKey, months: number): MonthKey {
  if (!isValidMonthKey(month)) throw new RangeError(`Invalid month key: ${String(month)}`);
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  return `${pad(Math.floor(index / 12), 4)}-${pad((((index % 12) + 12) % 12) + 1)}`;
}

/** Number of days in the month (28–31). */
export function daysInMonth(month: MonthKey): number {
  if (!isValidMonthKey(month)) throw new RangeError(`Invalid month key: ${String(month)}`);
  const [y, m] = month.split('-').map(Number);
  // Day 0 of the next month = the last day of this one.
  return new Date(y, m, 0, 12).getDate();
}

export function firstDayOfMonth(month: MonthKey): DateKey {
  if (!isValidMonthKey(month)) throw new RangeError(`Invalid month key: ${String(month)}`);
  return `${month}-01`;
}

export function lastDayOfMonth(month: MonthKey): DateKey {
  return `${month}-${pad(daysInMonth(month))}`;
}

/** Day of the week, 0 = Sunday … 6 = Saturday. */
export function weekday(key: DateKey): number {
  return parseDateKey(key).getDay();
}

/** The first day of the week containing `key`; weeks start on `weekStartsOn` (0 = Sunday). */
export function startOfWeek(key: DateKey, weekStartsOn = 0): DateKey {
  return addDays(key, -((weekday(key) - weekStartsOn + 7) % 7));
}

const monthYearFmt = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

/** "December 2026". */
export function formatMonth(month: MonthKey): string {
  return monthYearFmt.format(parseDateKey(firstDayOfMonth(month)));
}

const fullDateFmt = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

/** "Saturday, December 5, 2026" (for screen-reader labels). */
export function formatFullDate(key: DateKey): string {
  return fullDateFmt.format(parseDateKey(key));
}

const monthDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** A short range: "Nov 30 – Dec 6", "Dec 7 – 13", "Dec 27 – Jan 2". */
export function formatDayRange(from: DateKey, to: DateKey): string {
  const end = monthOf(from) === monthOf(to) ? String(parseDateKey(to).getDate()) : null;
  return `${monthDayFmt.format(parseDateKey(from))} – ${end ?? monthDayFmt.format(parseDateKey(to))}`;
}

/** "Nov 8" (chart labels). */
export function formatMonthDay(key: DateKey): string {
  return monthDayFmt.format(parseDateKey(key));
}

const shortMonthFmt = new Intl.DateTimeFormat('en-US', { month: 'short' });

/** "Nov" (chart labels). */
export function formatShortMonth(month: MonthKey): string {
  return shortMonthFmt.format(parseDateKey(firstDayOfMonth(month)));
}
