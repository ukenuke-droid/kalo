import { describe, expect, it } from 'vitest';
import { goalInView, linearScale, niceStep, timeTicks, yAxis } from '../src/lib/chartScale';
import { movingAverage } from '../src/lib/trend';
import {
  changeDirection,
  formatChange,
  formatWeight,
  inDateRange,
  rangeStart,
  weightInputText,
  weightStats,
} from '../src/lib/weight';
import { checkGoalWeight, checkWeight } from '../src/lib/validation';

const w = (date: string, weightLb: number) => ({ date, weightLb });

describe('movingAverage', () => {
  it('is empty with no weigh-ins', () => {
    expect(movingAverage([])).toEqual([]);
  });

  it('a single weigh-in is its own trend', () => {
    expect(movingAverage([w('2026-12-01', 180)])).toEqual([
      { date: '2026-12-01', trendLb: 180, count: 1 },
    ]);
  });

  it('averages what exists over the first days', () => {
    const t = movingAverage([w('2026-12-01', 180), w('2026-12-02', 182), w('2026-12-03', 178)]);
    expect(t.map((p) => p.trendLb)).toEqual([180, 181, 180]);
    expect(t.map((p) => p.count)).toEqual([1, 2, 3]);
  });

  it('uses the trailing 7 calendar days (D-6 … D)', () => {
    const days = [180, 181, 182, 183, 184, 185, 186, 187].map((lb, i) =>
      w(`2026-12-0${i + 1}`, lb),
    );
    const t = movingAverage(days);
    // Dec 7: Dec 1–7 → mean 183. Dec 8: Dec 2–8 → mean 184 (Dec 1 dropped).
    expect(t[6]).toEqual({ date: '2026-12-07', trendLb: 183, count: 7 });
    expect(t[7]).toEqual({ date: '2026-12-08', trendLb: 184, count: 7 });
  });

  it('skips missed days instead of filling them in', () => {
    const t = movingAverage([w('2026-12-01', 180), w('2026-12-04', 184), w('2026-12-07', 182)]);
    expect(t.map((p) => [p.trendLb, p.count])).toEqual([
      [180, 1],
      [182, 2],
      [182, 3],
    ]);
    // Dec 8 window is Dec 2–8: Dec 1 is out.
    const next = movingAverage([
      w('2026-12-01', 180),
      w('2026-12-04', 184),
      w('2026-12-07', 182),
      w('2026-12-08', 186),
    ]);
    expect(next.at(-1)).toEqual({ date: '2026-12-08', trendLb: 184, count: 3 });
  });

  it('restarts after a gap of a week or more', () => {
    const t = movingAverage([w('2026-11-01', 190), w('2026-11-02', 192), w('2026-11-20', 185)]);
    expect(t.at(-1)).toEqual({ date: '2026-11-20', trendLb: 185, count: 1 });
  });

  it('sorts unsorted input and keeps one point per date', () => {
    const t = movingAverage([w('2026-12-03', 178), w('2026-12-01', 180), w('2026-12-01', 182)]);
    expect(t.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-03']);
    expect(t[0].trendLb).toBe(182);
    expect(t[1].trendLb).toBe(180);
  });

  it('counts calendar days across a DST change and a month edge', () => {
    // Nov 1 2026 is the DST end in New York (tests run in America/New_York).
    const t = movingAverage([w('2026-10-27', 180), w('2026-11-02', 186), w('2026-11-03', 190)]);
    expect(t[1]).toMatchObject({ trendLb: 183, count: 2 }); // Oct 27 is D-6
    expect(t[2]).toMatchObject({ trendLb: 188, count: 2 }); // Oct 27 is D-7: out
  });
});

describe('weight validation', () => {
  it('accepts 50–700 lb and rounds to 0.1', () => {
    expect(checkWeight('182.44')).toEqual({ ok: true, value: 182.4 });
    expect(checkWeight(' 182,5 ')).toEqual({ ok: true, value: 182.5 });
    expect(checkWeight('50')).toEqual({ ok: true, value: 50 });
    expect(checkWeight('700')).toEqual({ ok: true, value: 700 });
  });

  it('gives friendly errors', () => {
    expect(checkWeight('')).toEqual({ ok: false, error: 'Enter your weight.' });
    expect(checkWeight('abc')).toEqual({ ok: false, error: 'Use numbers only, like 182.4.' });
    expect(checkWeight('49.9')).toEqual({ ok: false, error: 'Weight goes from 50 to 700 lb.' });
    expect(checkWeight('700.1')).toEqual({ ok: false, error: 'Weight goes from 50 to 700 lb.' });
  });

  it('goal weight is optional', () => {
    expect(checkGoalWeight('  ')).toEqual({ ok: true, value: null });
    expect(checkGoalWeight('175')).toEqual({ ok: true, value: 175 });
    expect(checkGoalWeight('20')).toEqual({ ok: false, error: 'Weight goes from 50 to 700 lb.' });
  });
});

describe('ranges and stats', () => {
  const today = '2026-12-05';

  it('range start counts days back from today; All starts at the first weigh-in', () => {
    expect(rangeStart('1M', today)).toBe('2026-11-05');
    expect(rangeStart('3M', today)).toBe('2026-09-05');
    expect(rangeStart('1Y', today)).toBe('2025-12-05');
    expect(rangeStart('all', today, '2024-03-01')).toBe('2024-03-01');
    expect(rangeStart('all', today)).toBe(today);
  });

  it('filters by date inclusively', () => {
    const items = [w('2026-11-04', 1), w('2026-11-05', 2), w('2026-12-05', 3), w('2026-12-06', 4)];
    expect(inDateRange(items, '2026-11-05', today).map((i) => i.weightLb)).toEqual([2, 3]);
  });

  it('computes current trend, range change and distance to goal', () => {
    const entries = [
      w('2026-08-01', 200), // outside 3M
      w('2026-10-01', 190),
      w('2026-10-02', 188),
      w('2026-12-04', 184),
      w('2026-12-05', 182),
    ];
    const s = weightStats(entries, '3M', today, 175);
    expect(s.current).toEqual({ date: today, trendLb: 183, count: 2 });
    expect(s.hasTrend).toBe(true);
    // First trend point in range: Oct 1 (190, alone in its window); last: Dec 5 (183).
    expect(s.changeFrom).toBe('2026-10-01');
    expect(s.change).toBe(-7);
    expect(s.toGoal).toBe(8);

    const all = weightStats(entries, 'all', today);
    expect(all.changeFrom).toBe('2026-08-01');
    expect(all.change).toBe(-17);
    expect(all.toGoal).toBeNull();
  });

  it('has no change with fewer than two weigh-ins in the range', () => {
    const entries = [w('2026-08-01', 200), w('2026-12-01', 190)];
    const s = weightStats(entries, '1M', today, 190);
    expect(s.change).toBeNull();
    expect(s.changeFrom).toBeNull();
    expect(s.toGoal).toBe(0);
  });

  it('handles no weigh-ins and a single one', () => {
    expect(weightStats([], '3M', today)).toEqual({
      current: null,
      hasTrend: false,
      change: null,
      changeFrom: null,
      toGoal: null,
    });
    const one = weightStats([w(today, 181)], '3M', today, 185);
    expect(one.hasTrend).toBe(false);
    expect(one.current?.trendLb).toBe(181);
    expect(one.toGoal).toBe(-4);
  });

  it('formats weights and changes neutrally', () => {
    expect(formatWeight(182)).toBe('182.0');
    expect(formatWeight(182.46)).toBe('182.5');
    expect(weightInputText(180)).toBe('180');
    expect(weightInputText(180.25)).toBe('180.3');
    expect(formatChange(-1.234)).toBe('−1.2');
    expect(formatChange(0.8)).toBe('+0.8');
    expect(formatChange(0.04)).toBe('0.0');
    expect(changeDirection(-0.04)).toBe('flat');
    expect(changeDirection(0.05)).toBe('up');
  });
});

describe('chart scaling', () => {
  it('linear scale maps a domain and centers a zero-width one', () => {
    const s = linearScale(0, 10, 100, 0);
    expect(s(0)).toBe(100);
    expect(s(5)).toBe(50);
    expect(linearScale(3, 3, 0, 10)(3)).toBe(5);
  });

  it('nice steps', () => {
    expect(niceStep(0.7)).toBe(1);
    expect(niceStep(1.3)).toBe(2);
    expect(niceStep(2.2)).toBe(5);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(7)).toBe(10);
    expect(niceStep(0.3)).toBe(0.5);
  });

  it('y axis pads, keeps a minimum span and lands on nice ticks', () => {
    const a = yAxis([180.2, 184.6]);
    expect(a.min).toBeLessThan(180.2);
    expect(a.max).toBeGreaterThan(184.6);
    expect(a.ticks[0]).toBe(a.min);
    expect(a.ticks.at(-1)).toBe(a.max);
    for (const t of a.ticks)
      expect(Math.abs(t / a.step - Math.round(t / a.step))).toBeLessThan(1e-9);

    const flat = yAxis([182, 182]);
    expect(flat.max - flat.min).toBeGreaterThanOrEqual(4);
    expect(flat.min).toBeLessThan(182);
    expect(flat.max).toBeGreaterThan(182);

    const wide = yAxis([150, 230]);
    expect(wide.ticks.length).toBeGreaterThanOrEqual(3);
    expect(wide.ticks.length).toBeLessThanOrEqual(7);
  });

  it('keeps a far-away goal out of the y range', () => {
    expect(goalInView(178, 180, 184)).toBe(true);
    expect(goalInView(150, 180, 184)).toBe(false);
    expect(goalInView(150, 160, 200)).toBe(true);
  });

  it('time ticks: days for a month, ending on the last day', () => {
    const t = timeTicks('2026-11-05', '2026-12-05');
    expect(t.at(-1)).toEqual({ date: '2026-12-05', label: 'Dec 5' });
    expect(t.length).toBeLessThanOrEqual(5);
    expect(t.map((x) => x.label)).toEqual(['Nov 7', 'Nov 14', 'Nov 21', 'Nov 28', 'Dec 5']);
  });

  it('time ticks: months for longer ranges, January shows the year', () => {
    expect(timeTicks('2026-09-05', '2026-12-05').map((x) => x.label)).toEqual([
      'Oct',
      'Nov',
      'Dec',
    ]);
    const year = timeTicks('2025-12-05', '2026-12-05');
    expect(year.length).toBeLessThanOrEqual(5);
    expect(year.map((x) => x.label)).toEqual(['2026', 'Apr', 'Jul', 'Oct']);
    const many = timeTicks('2015-06-01', '2026-12-05');
    expect(many.length).toBeLessThanOrEqual(5);
    expect(many.at(-1)?.label).toBe('2026');
  });

  it('time ticks for a single day', () => {
    expect(timeTicks('2026-12-05', '2026-12-05')).toEqual([{ date: '2026-12-05', label: 'Dec 5' }]);
  });
});
