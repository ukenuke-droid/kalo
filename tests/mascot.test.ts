// Bean's mood selection, streaks and lines (PROJECT.md §6b), including the tone rules:
// no sad or shaming moods, never cheering a finished day under 50% of the goal.
import { describe, expect, it } from 'vitest';
import { addDays, toDateKey, type DateKey } from '../src/lib/dates';
import { LINE_MAX, LINES, pickLine } from '../src/mascot/lines';
import {
  crossedFiveTowardGoal,
  isFullWeek,
  isStreakMilestone,
  LOG_REACTION_MS,
  loggingStreak,
  MOODS,
  selectMood,
  WEIGH_IN_REACTION_MS,
  type DayLog,
  type MoodInput,
  type MoodWeighIn,
} from '../src/mascot/moods';

// Sat Dec 5 2026, local time (tests run in America/New_York).
const at = (hour: number, minute = 0) => new Date(2026, 11, 5, hour, minute);
const NOON = at(12, 30);
const TODAY: DateKey = '2026-12-05';
const GOAL = 2000;

/** `days` consecutive logged days ending on `end`. */
function run(end: DateKey, days: number): DateKey[] {
  return Array.from({ length: days }, (_, i) => addDays(end, -i));
}

const day = (total: number, count = total > 0 ? 1 : 0, lastEntryAt?: string): DayLog =>
  lastEntryAt ? { total, count, lastEntryAt } : { total, count };

const EMPTY = day(0, 0);

/** An entry logged `msAgo` before `now`. */
const loggedAgo = (now: Date, msAgo: number) => new Date(now.getTime() - msAgo).toISOString();

function input(over: Partial<MoodInput> = {}): MoodInput {
  return {
    now: NOON,
    goal: GOAL,
    today: EMPTY,
    yesterday: EMPTY,
    loggedDates: [],
    weights: [],
    ...over,
  };
}

/** Today logged long enough ago that the reaction is over. */
const settledToday = (total: number, count = 2) =>
  day(total, count, loggedAgo(NOON, LOG_REACTION_MS + 60_000));

describe('loggingStreak', () => {
  it('counts consecutive logged days ending today', () => {
    expect(loggingStreak(run(TODAY, 5), TODAY)).toEqual({ days: 5, includesToday: true });
  });

  it('still counts up to yesterday while today has nothing logged yet', () => {
    expect(loggingStreak(run('2026-12-04', 4), TODAY)).toEqual({ days: 4, includesToday: false });
  });

  it('stops at a gap', () => {
    const dates = [...run(TODAY, 3), ...run('2026-11-30', 10)]; // Dec 3–5, gap on Dec 2
    expect(loggingStreak(dates, TODAY).days).toBe(3);
  });

  it('is 0 when neither today nor yesterday is logged', () => {
    expect(loggingStreak(run('2026-12-03', 9), TODAY).days).toBe(0);
    expect(loggingStreak([], TODAY).days).toBe(0);
  });

  it('ignores duplicates and order, and crosses months, years and DST', () => {
    const dates = [...run('2027-01-02', 70), '2027-01-02', '2026-11-20'];
    expect(loggingStreak(dates.reverse(), '2027-01-02').days).toBe(70); // back to Oct 25 2026
    expect(loggingStreak(new Set(run('2026-11-02', 3)), '2026-11-02').days).toBe(3); // DST end
  });
});

describe('streak milestones', () => {
  it('are 3, 7, 14, 30, then every 30 days', () => {
    const hits = Array.from({ length: 200 }, (_, i) => i + 1).filter(isStreakMilestone);
    expect(hits).toEqual([3, 7, 14, 30, 60, 90, 120, 150, 180]);
    expect(isStreakMilestone(360)).toBe(true);
    expect(isStreakMilestone(0)).toBe(false);
  });

  it('a full week is every multiple of 7', () => {
    expect([7, 14, 21, 28, 70].every(isFullWeek)).toBe(true);
    expect([0, 1, 6, 8, 30].some(isFullWeek)).toBe(false);
  });
});

describe('selectMood: states', () => {
  it('is idle by default', () => {
    expect(selectMood(input())).toMatchObject({ mood: 'idle', reason: 'default' });
    expect(selectMood(input({ today: settledToday(900), loggedDates: [TODAY] })).mood).toBe('idle');
  });

  it('over the goal today → cozy', () => {
    const result = selectMood(input({ today: settledToday(2400), loggedDates: run(TODAY, 2) }));
    expect(result).toMatchObject({ mood: 'cozy', reason: 'over-goal' });
  });

  it('exactly at the goal is not over', () => {
    expect(selectMood(input({ today: settledToday(GOAL), loggedDates: [TODAY] })).mood).toBe(
      'idle',
    );
  });

  it('yesterday finished over the goal → cozy until today is logged', () => {
    const base = { yesterday: day(2600), loggedDates: run('2026-12-04', 2) };
    expect(selectMood(input(base))).toMatchObject({ mood: 'cozy', reason: 'over-yesterday' });
    const logged = selectMood(
      input({ ...base, today: settledToday(500), loggedDates: run(TODAY, 3) }),
    );
    expect(logged.mood).not.toBe('cozy');
  });

  it('a whole number of weeks logged every day → proud', () => {
    for (const days of [7, 14, 21, 63]) {
      const result = selectMood(
        input({ today: settledToday(1500), loggedDates: run(TODAY, days) }),
      );
      expect(result).toMatchObject({ mood: 'proud', reason: 'full-week', streak: days });
    }
    expect(selectMood(input({ today: settledToday(1500), loggedDates: run(TODAY, 8) })).mood).toBe(
      'idle',
    );
  });

  it('proud needs today logged (the streak of 7 must include today)', () => {
    const result = selectMood(input({ yesterday: day(1500), loggedDates: run('2026-12-04', 7) }));
    expect(result.mood).toBe('idle');
    expect(result.streak).toBe(7);
  });

  it('over the goal beats proud (cozy, never a medal for that day)', () => {
    const result = selectMood(input({ today: settledToday(2500), loggedDates: run(TODAY, 7) }));
    expect(result.mood).toBe('cozy');
  });
});

describe('selectMood: sleepy window', () => {
  it('from 10 pm until 5 am with nothing logged today → sleepy', () => {
    for (const now of [
      at(22),
      at(23, 59),
      new Date(2026, 11, 6, 0, 30),
      new Date(2026, 11, 6, 4, 59),
    ]) {
      expect(selectMood(input({ now }))).toMatchObject({ mood: 'sleepy', reason: 'late-night' });
    }
  });

  it('not before 10 pm or from 5 am', () => {
    expect(selectMood(input({ now: at(21, 59) })).mood).toBe('idle');
    expect(selectMood(input({ now: new Date(2026, 11, 6, 5, 0) })).mood).toBe('idle');
  });

  it('not when something is logged today', () => {
    const now = at(22, 30);
    const today = day(1500, 2, loggedAgo(now, LOG_REACTION_MS * 3));
    expect(selectMood(input({ now, today, loggedDates: [TODAY] })).mood).toBe('idle');
  });

  it('beats yesterday-over-goal cozy at night', () => {
    expect(selectMood(input({ now: at(23), yesterday: day(2600) })).mood).toBe('sleepy');
  });
});

describe('selectMood: reactions to logging', () => {
  it('first log of the day → cheer, for LOG_REACTION_MS', () => {
    const today = day(400, 1, loggedAgo(NOON, 5_000));
    const result = selectMood(input({ today, loggedDates: [TODAY] }));
    expect(result).toMatchObject({ mood: 'cheer', reason: 'first-log' });
    expect(result.until).toBe(Date.parse(today.lastEntryAt!) + LOG_REACTION_MS);

    const later = new Date(result.until! + 1);
    expect(selectMood(input({ now: later, today, loggedDates: [TODAY] })).mood).toBe('idle');
  });

  it('another entry → happy', () => {
    const today = day(900, 3, loggedAgo(NOON, 1_000));
    expect(selectMood(input({ today, loggedDates: [TODAY] }))).toMatchObject({
      mood: 'happy',
      reason: 'logged',
    });
  });

  it('logging is praised even when it tips the day over the goal (happy, then cozy)', () => {
    const today = day(2300, 4, loggedAgo(NOON, 1_000));
    expect(selectMood(input({ today, loggedDates: [TODAY] })).mood).toBe('happy');
    const later = new Date(NOON.getTime() + LOG_REACTION_MS);
    expect(selectMood(input({ now: later, today, loggedDates: [TODAY] })).mood).toBe('cozy');
  });

  it('the first log that reaches a streak milestone → cheer (3, 7, 14, 30, 60…)', () => {
    for (const days of [3, 7, 14, 30, 60, 90]) {
      const today = day(500, 1, loggedAgo(NOON, 1_000));
      const result = selectMood(input({ today, loggedDates: run(TODAY, days) }));
      expect(result).toMatchObject({ mood: 'cheer', reason: 'streak-milestone', streak: days });
    }
    const today = day(500, 1, loggedAgo(NOON, 1_000));
    expect(selectMood(input({ today, loggedDates: run(TODAY, 45) })).reason).toBe('first-log');
  });

  it('after the milestone cheer, a full week settles into proud', () => {
    const today = day(500, 1, loggedAgo(NOON, LOG_REACTION_MS + 1));
    expect(selectMood(input({ today, loggedDates: run(TODAY, 7) })).mood).toBe('proud');
  });

  it('an entry from long ago (or the future) is not a reaction', () => {
    const old = day(900, 1, loggedAgo(NOON, 60 * 60_000));
    expect(selectMood(input({ today: old, loggedDates: [TODAY] })).mood).toBe('idle');
    const future = day(900, 1, loggedAgo(NOON, -5 * 60_000));
    expect(selectMood(input({ today: future, loggedDates: [TODAY] })).mood).toBe('idle');
  });
});

describe('selectMood: weigh-ins', () => {
  const written = (minutesAgo: number) => loggedAgo(NOON, minutesAgo * 60_000);
  const w = (date: DateKey, weightLb: number, minutesAgo = 600): MoodWeighIn => ({
    date,
    weightLb,
    createdAt: written(minutesAgo),
    updatedAt: written(minutesAgo),
  });

  it('a weigh-in → happy', () => {
    const result = selectMood(input({ weights: [w(TODAY, 180, 1)] }));
    expect(result).toMatchObject({ mood: 'happy', reason: 'weigh-in' });
    expect(result.until).toBe(Date.parse(written(1)) + WEIGH_IN_REACTION_MS);
  });

  it('a weigh-in going up → cozy (no goal set)', () => {
    const weights = [w('2026-12-04', 180), w(TODAY, 181.2, 1)];
    expect(selectMood(input({ weights }))).toMatchObject({ mood: 'cozy', reason: 'weigh-in-away' });
  });

  it('a weigh-in moving away from the goal → cozy', () => {
    const weights = [w('2026-12-04', 180), w(TODAY, 180.8, 1)];
    expect(selectMood(input({ weights, goalWeightLb: 170 })).mood).toBe('cozy');
    // Goal above: going down is away from it.
    const down = [w('2026-12-04', 150), w(TODAY, 149, 1)];
    expect(selectMood(input({ weights: down, goalWeightLb: 160 })).mood).toBe('cozy');
  });

  it('the 7-day trend moving toward the goal → cheer', () => {
    const weights = [w('2026-12-02', 182), w('2026-12-04', 181), w(TODAY, 180.4, 1)];
    expect(selectMood(input({ weights, goalWeightLb: 170 }))).toMatchObject({
      mood: 'cheer',
      reason: 'weigh-in-toward-goal',
    });
    // Goal above, trend going up toward it.
    const up = [w('2026-12-02', 150), w('2026-12-04', 151), w(TODAY, 152, 1)];
    expect(selectMood(input({ weights: up, goalWeightLb: 160 })).mood).toBe('cheer');
  });

  it('crossing a 5 lb mark toward the goal → cheer', () => {
    expect(crossedFiveTowardGoal(185.02, 184.98, 170)).toBe(true);
    expect(crossedFiveTowardGoal(185, 184.8, 170)).toBe(false); // already at the mark
    expect(crossedFiveTowardGoal(184.98, 185.02, 170)).toBe(false); // wrong way
    expect(crossedFiveTowardGoal(149.9, 150.1, 160)).toBe(true);
    // Trend 185.04 → 184.99 (a move of 0.05, too small to count as "toward"), but it crosses 185.
    const weights = [w('2026-12-04', 185.04), w(TODAY, 185.04, 1)];
    const crossing = [...weights.slice(0, 1), { ...weights[1], weightLb: 184.94 }];
    expect(selectMood(input({ weights: crossing, goalWeightLb: 170 })).mood).toBe('cheer');
  });

  it('no goal set: never cheers about weight', () => {
    const weights = [w('2026-12-02', 182), w('2026-12-04', 181), w(TODAY, 180.4, 1)];
    expect(selectMood(input({ weights })).mood).toBe('happy');
  });

  it('the reaction lasts WEIGH_IN_REACTION_MS', () => {
    const weights = [w(TODAY, 180, WEIGH_IN_REACTION_MS / 60_000 + 1)];
    expect(selectMood(input({ weights })).mood).toBe('idle');
  });

  it('the most recent reaction wins', () => {
    const weights = [w('2026-12-04', 180), w(TODAY, 182, 3)]; // up, 3 min ago
    const loggedNow = day(600, 2, loggedAgo(NOON, 10_000));
    expect(selectMood(input({ weights, today: loggedNow, loggedDates: [TODAY] })).mood).toBe(
      'happy',
    );
    const loggedBefore = day(600, 2, loggedAgo(NOON, 100_000));
    const weighedAfter = [w('2026-12-04', 180), w(TODAY, 182, 1)];
    expect(
      selectMood(input({ weights: weighedAfter, today: loggedBefore, loggedDates: [TODAY] })).mood,
    ).toBe('cozy');
  });

  it('uses the most recently saved weigh-in, compared with the one dated before it', () => {
    // Fixing last week's weigh-in today (saved just now): compared with the day before it.
    const weights = [w('2026-11-27', 183), w('2026-11-28', 182, 1), w(TODAY, 180, 600)];
    expect(selectMood(input({ weights })).mood).toBe('happy');
  });
});

describe('tone rules', () => {
  it('there is no sad, worried or disappointed mood', () => {
    expect([...MOODS].sort()).toEqual(['cheer', 'cozy', 'happy', 'idle', 'proud', 'sleepy']);
  });

  it('a finished day under 50% of the goal → idle, never cheer or proud', () => {
    // Yesterday finished at 40%, today not logged yet — with a streak that would be a week.
    const result = selectMood(input({ yesterday: day(800, 2), loggedDates: run('2026-12-04', 7) }));
    expect(result).toMatchObject({ mood: 'idle', reason: 'low-day' });
  });

  it('today after 10 pm under 50% counts as finished: idle, not proud', () => {
    const now = at(22, 30);
    const today = day(700, 2, loggedAgo(now, LOG_REACTION_MS * 5));
    const result = selectMood(input({ now, today, loggedDates: run(TODAY, 14) }));
    expect(result).toMatchObject({ mood: 'idle', reason: 'low-day' });
  });

  it('a log reaction on a low finished day is happy, never cheer', () => {
    const now = at(23);
    // Today's first (and only) entry, a streak milestone, but the day is finishing under 50%.
    const today = day(300, 1, loggedAgo(now, 1_000));
    const result = selectMood(input({ now, today, loggedDates: run(TODAY, 7) }));
    expect(result.mood).toBe('happy');
  });

  it('a weigh-in toward the goal on a low finished day is happy, never cheer', () => {
    const weights: MoodWeighIn[] = [
      { date: '2026-12-04', weightLb: 181, createdAt: loggedAgo(NOON, 86_400_000) },
      { date: TODAY, weightLb: 180, createdAt: loggedAgo(NOON, 60_000) },
    ];
    const result = selectMood(input({ weights, goalWeightLb: 170, yesterday: day(600) }));
    expect(result.mood).toBe('happy');
  });

  it('exactly 50% is not a low day', () => {
    const result = selectMood(input({ yesterday: day(1000), loggedDates: ['2026-12-04'] }));
    expect(result.reason).toBe('default');
  });

  it('a day with nothing logged is never judged', () => {
    expect(selectMood(input({ yesterday: EMPTY })).reason).toBe('default');
  });

  it('no combination of inputs produces anything outside the six moods', () => {
    const totals = [0, 300, 999, 1000, 1999, 2000, 2001, 5000];
    const hours = [0, 4, 5, 9, 12, 21, 22, 23];
    for (const t of totals) {
      for (const y of totals) {
        for (const h of hours) {
          const now = at(h);
          const result = selectMood(
            input({
              now,
              today: t ? day(t, 1, loggedAgo(now, 1_000)) : EMPTY,
              yesterday: y ? day(y) : EMPTY,
              loggedDates: t ? run(toDateKey(now), 7) : run(addDays(toDateKey(now), -1), 6),
            }),
          );
          expect(MOODS).toContain(result.mood);
          // Under-50% finished days never get cheer or proud.
          const lowYesterday = !t && y > 0 && y < GOAL / 2;
          const lowTonight = h >= 22 && t > 0 && t < GOAL / 2;
          if (lowYesterday || lowTonight) expect(['cheer', 'proud']).not.toContain(result.mood);
        }
      }
    }
  });
});

describe('lines', () => {
  const all = MOODS.flatMap((mood) => LINES[mood].map((line) => ({ mood, line })));

  it('every mood has at least 10 lines, all different', () => {
    for (const mood of MOODS) {
      expect(LINES[mood].length).toBeGreaterThanOrEqual(10);
      expect(new Set(LINES[mood]).size).toBe(LINES[mood].length);
    }
  });

  it('every line is under 60 characters', () => {
    for (const { line } of all) {
      expect(line.length, line).toBeLessThanOrEqual(LINE_MAX);
      expect(line.trim()).toBe(line);
      expect(line.length).toBeGreaterThan(0);
    }
  });

  // Words that would praise low intake, comment on bodies, or scold.
  const BANNED: [string, RegExp][] = [
    ['numbers (no calorie counts)', /\d/],
    ['"only"', /\bonly\b/i],
    ['calories', /\bcal(orie)?s?\b/i],
    [
      'body or looks',
      /\b(body|fat|thin|skinny|slim|weight|pounds?|lbs?|belly|tummy|waist|figure|size|curves?|pretty|beautiful|ugly|gorgeous|cute|looks?|shape)\b/i,
    ],
    [
      'diet talk',
      /\b(diet|dieting|burn|burned|starv\w*|hungry|restrict\w*|deficit|cheat(ed|ing)?|junk|guilty|clean eating|earn(ed)?)\b/i,
    ],
    [
      'scolding or shame',
      /\b(bad|shame\w*|guilt\w*|naughty|lazy|fail\w*|should|must|need to|don[’']t forget|forgot|missed|oops|uh[- ]oh|too much|overate|overeat\w*|binge\w*|careful|again\?)\b/i,
    ],
    ['sad or disappointed', /\b(sad|disappoint\w*|sorry|upset|worried|cry|tears?|sigh)\b/i],
    ['eating less', /\b(less|little food|barely|skip(ped)?|light day|under goal)\b/i],
  ];

  for (const [what, pattern] of BANNED) {
    it(`no line contains ${what}`, () => {
      const hits = all.filter(({ line }) => pattern.test(line));
      expect(hits).toEqual([]);
    });
  }

  it('the neutral idle pool (used for low days) never praises', () => {
    const praise =
      /\b(great|good|nice job|well done|proud|amazing|yay|woo\w*|hooray|win|champ|star)\b/i;
    expect(LINES.idle.filter((line) => praise.test(line))).toEqual([]);
  });

  it('cozy lines are supportive (the spec’s examples are in the pool)', () => {
    expect(LINES.cozy).toContain('One day doesn’t define the week.');
    expect(LINES.cozy).toContain('Cozy day. Tomorrow’s fresh!');
  });

  it('pickLine picks from the mood’s pool and never repeats the previous line', () => {
    for (const mood of MOODS) {
      let previous: string | null = null;
      for (let i = 0; i < 30; i++) {
        const line = pickLine(mood, previous, () => (i * 0.37) % 1);
        expect(LINES[mood]).toContain(line);
        expect(line).not.toBe(previous);
        previous = line;
      }
    }
    expect(pickLine('idle', null, () => 0.9999)).toBe(LINES.idle[LINES.idle.length - 1]);
  });
});
