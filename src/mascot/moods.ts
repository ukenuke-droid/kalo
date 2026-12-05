// Bean's mood (PROJECT.md §6b). A pure function of today's log, yesterday's log, the logging
// streak, the weigh-ins and the clock — no database, no DOM — so the tone rules are unit-tested
// (tests/mascot.test.ts).
//
// Precedence, highest first (the first rule that applies wins):
//   1. A fresh reaction — whichever happened last, a weigh-in or a log entry for today:
//        weigh-in: moved away from the goal weight (or up, with no goal) → cozy
//                  7-day trend moved toward the goal, or crossed a 5 lb mark toward it → cheer
//                  otherwise → happy
//        log entry: today's first entry lands on a streak milestone (3, 7, 14, 30, then every
//                  30) → cheer; today's first entry → cheer; any other entry → happy
//      A log reaction lasts LOG_REACTION_MS, a weigh-in reaction WEIGH_IN_REACTION_MS, counted
//      from the record's own timestamp. While a finished day is "low" (rule 3), cheer becomes
//      happy: Bean thanks you for logging but never celebrates eating very little.
//   2. Late at night (SLEEPY_FROM … SLEEPY_UNTIL) with nothing logged today → sleepy
//   3. A finished day under 50% of the goal → idle (neutral lines; never cheer or proud).
//      "Finished" = yesterday while today has nothing logged, or today after SLEEPY_FROM.
//   4. Today is over the goal → cozy
//   5. Nothing logged today yet and yesterday finished over the goal → cozy (fresh-start lines)
//   6. Today is logged and the streak is a whole number of weeks (7, 14, 21, …) → proud
//   7. idle
//
// Streaks count logging (days with at least one entry), never eating less. There is no sad,
// worried or disappointed mood at all: the worst day Bean can have is a cozy one.
import { addDays, toDateKey, type DateKey } from '../lib/dates';
import { movingAverage } from '../lib/trend';

export const MOODS = ['idle', 'happy', 'cheer', 'cozy', 'sleepy', 'proud'] as const;
export type Mood = (typeof MOODS)[number];

export function isMood(value: unknown): value is Mood {
  return typeof value === 'string' && (MOODS as readonly string[]).includes(value);
}

/** How long Bean reacts to a log entry (after its createdAt). */
export const LOG_REACTION_MS = 2 * 60 * 1000;
/** How long Bean reacts to a weigh-in (after it was saved): long enough to walk over to Today. */
export const WEIGH_IN_REACTION_MS = 10 * 60 * 1000;
/** Sleepy hours: from 22:00 until 04:59 (local). */
export const SLEEPY_FROM = 22;
export const SLEEPY_UNTIL = 5;
/** A finished day under this share of the goal never gets cheered. */
export const LOW_DAY_SHARE = 0.5;
/** A trend move smaller than this (lb) doesn't count as "toward the goal" (noise). */
const TREND_EPSILON = 0.05;

export interface DayLog {
  /** Calories logged (rounded entries, like the Today total). */
  total: number;
  /** Number of entries. */
  count: number;
  /** createdAt of the newest entry (ISO). */
  lastEntryAt?: string;
}

/** The weigh-in fields the mood needs (a WeightEntry fits). */
export interface MoodWeighIn {
  date: DateKey;
  weightLb: number;
  createdAt: string;
  updatedAt?: string;
}

export interface MoodInput {
  now: Date;
  /** Daily calorie goal. */
  goal: number;
  goalWeightLb?: number;
  /** The day containing `now`. */
  today: DayLog;
  /** The day before. */
  yesterday: DayLog;
  /** Every date with at least one log entry (any order; duplicates are fine). */
  loggedDates: Iterable<DateKey>;
  /** Every weigh-in (any order). */
  weights: readonly MoodWeighIn[];
}

export type MoodReason =
  | 'weigh-in-away'
  | 'weigh-in-toward-goal'
  | 'weigh-in'
  | 'streak-milestone'
  | 'first-log'
  | 'logged'
  | 'late-night'
  | 'low-day'
  | 'over-goal'
  | 'over-yesterday'
  | 'full-week'
  | 'default';

export interface MoodResult {
  mood: Mood;
  reason: MoodReason;
  /** Current logging streak in days (see loggingStreak). */
  streak: number;
  /** When a reaction ends (epoch ms); the mood should be worked out again then. */
  until?: number;
}

// ---- streaks ----

export interface Streak {
  /** Consecutive days with at least one entry. */
  days: number;
  /** Whether today is one of them. When it isn't, the streak still counts up to yesterday:
   * it isn't broken until today ends with nothing logged. */
  includesToday: boolean;
}

export function loggingStreak(loggedDates: Iterable<DateKey>, today: DateKey): Streak {
  const logged = loggedDates instanceof Set ? loggedDates : new Set(loggedDates);
  const includesToday = logged.has(today);
  let day = includesToday ? today : addDays(today, -1);
  let days = 0;
  while (logged.has(day)) {
    days += 1;
    day = addDays(day, -1);
  }
  return { days, includesToday };
}

/** Streak lengths Bean celebrates: 3, 7, 14, 30, then every 30 days (60, 90, …). */
export function isStreakMilestone(days: number): boolean {
  if (days === 3 || days === 7 || days === 14 || days === 30) return true;
  return days > 30 && days % 30 === 0;
}

/** A whole number of weeks (7, 14, 21, …) logged every day. */
export function isFullWeek(days: number): boolean {
  return days >= 7 && days % 7 === 0;
}

// ---- day helpers ----

export function isOverGoal(day: DayLog, goal: number): boolean {
  return day.count > 0 && day.total > goal;
}

/** Something logged, but under half the goal. */
export function isLowDay(day: DayLog, goal: number): boolean {
  return day.count > 0 && day.total < goal * LOW_DAY_SHARE;
}

export function isSleepyHour(now: Date): boolean {
  const hour = now.getHours();
  return hour >= SLEEPY_FROM || hour < SLEEPY_UNTIL;
}

function lateEvening(now: Date): boolean {
  return now.getHours() >= SLEEPY_FROM;
}

function writtenAt(w: MoodWeighIn): number {
  return Date.parse(w.updatedAt ?? w.createdAt);
}

/** A record written within `windowMs` before now (a little clock skew ahead is tolerated). */
function isFresh(at: number, now: number, windowMs: number): boolean {
  return Number.isFinite(at) && now - at < windowMs && at - now < 60_000;
}

// ---- weigh-ins ----

interface Reaction {
  mood: Mood;
  reason: MoodReason;
  at: number;
  until: number;
}

/** Did the trend cross a multiple of 5 lb on its way toward the goal? */
export function crossedFiveTowardGoal(prev: number, next: number, goal: number): boolean {
  if (goal < prev) {
    const mark = Math.ceil(next / 5) * 5; // first multiple of 5 at or above the new trend
    return next < prev && mark < prev && mark >= next;
  }
  if (goal > prev) {
    const mark = Math.floor(next / 5) * 5;
    return next > prev && mark > prev && mark <= next;
  }
  return false;
}

function weighInReaction(input: MoodInput, now: number): Reaction | null {
  if (input.weights.length === 0) return null;
  let latest = input.weights[0];
  for (const w of input.weights) if (writtenAt(w) > writtenAt(latest)) latest = w;
  const at = writtenAt(latest);
  if (!isFresh(at, now, WEIGH_IN_REACTION_MS)) return null;
  const until = at + WEIGH_IN_REACTION_MS;
  const happy: Reaction = { mood: 'happy', reason: 'weigh-in', at, until };

  // The weigh-in dated just before this one.
  let prev: MoodWeighIn | undefined;
  for (const w of input.weights) {
    if (w.date < latest.date && (!prev || w.date > prev.date)) prev = w;
  }
  if (!prev) return happy;

  const goal = input.goalWeightLb;
  const away =
    goal === undefined
      ? latest.weightLb > prev.weightLb
      : Math.abs(latest.weightLb - goal) > Math.abs(prev.weightLb - goal);
  if (away) return { mood: 'cozy', reason: 'weigh-in-away', at, until };
  if (goal === undefined) return happy;

  const trend = new Map(movingAverage(input.weights).map((p) => [p.date, p.trendLb]));
  const tNext = trend.get(latest.date);
  const tPrev = trend.get(prev.date);
  if (tNext === undefined || tPrev === undefined) return happy;
  const toward = Math.abs(tNext - goal) < Math.abs(tPrev - goal) - TREND_EPSILON;
  if (toward || crossedFiveTowardGoal(tPrev, tNext, goal)) {
    return { mood: 'cheer', reason: 'weigh-in-toward-goal', at, until };
  }
  return happy;
}

// ---- log entries ----

function logReaction(input: MoodInput, streak: Streak, now: number): Reaction | null {
  const { today } = input;
  if (today.count === 0 || !today.lastEntryAt) return null;
  const at = Date.parse(today.lastEntryAt);
  if (!isFresh(at, now, LOG_REACTION_MS)) return null;
  const until = at + LOG_REACTION_MS;
  if (today.count === 1) {
    if (streak.includesToday && isStreakMilestone(streak.days)) {
      return { mood: 'cheer', reason: 'streak-milestone', at, until };
    }
    return { mood: 'cheer', reason: 'first-log', at, until };
  }
  return { mood: 'happy', reason: 'logged', at, until };
}

// ---- the mood ----

export function selectMood(input: MoodInput): MoodResult {
  const { now, goal, today, yesterday } = input;
  const nowMs = now.getTime();
  const todayKey = toDateKey(now);
  const streak = loggingStreak(input.loggedDates, todayKey);
  const loggedToday = today.count > 0;

  // A finished day under half the goal: Bean stays neutral.
  const lowDay =
    (!loggedToday && isLowDay(yesterday, goal)) || (lateEvening(now) && isLowDay(today, goal));

  const result = (mood: Mood, reason: MoodReason, until?: number): MoodResult =>
    until === undefined
      ? { mood, reason, streak: streak.days }
      : { mood, reason, streak: streak.days, until };

  // 1. Reactions: the most recent one wins.
  const reactions = [weighInReaction(input, nowMs), logReaction(input, streak, nowMs)].filter(
    (r): r is Reaction => r !== null,
  );
  if (reactions.length > 0) {
    const latest = reactions.reduce((a, b) => (b.at > a.at ? b : a));
    if (lowDay && latest.mood === 'cheer') return result('happy', latest.reason, latest.until);
    return result(latest.mood, latest.reason, latest.until);
  }

  // 2–7. States.
  if (!loggedToday && isSleepyHour(now)) return result('sleepy', 'late-night');
  if (lowDay) return result('idle', 'low-day');
  if (isOverGoal(today, goal)) return result('cozy', 'over-goal');
  if (!loggedToday && isOverGoal(yesterday, goal)) return result('cozy', 'over-yesterday');
  if (loggedToday && isFullWeek(streak.days)) return result('proud', 'full-week');
  return result('idle', 'default');
}
