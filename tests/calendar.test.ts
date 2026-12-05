import { describe, expect, it } from 'vitest';
import { addLogEntry, getDayTotals } from '../src/db/repo';
import {
  dayStatus,
  gridRange,
  monthGrid,
  weekdayLabels,
  weeklyAverages,
  type CalendarWeek,
} from '../src/lib/calendar';
import {
  addMonths,
  daysInMonth,
  diffDays,
  firstDayOfMonth,
  formatDayRange,
  formatFullDate,
  formatMonth,
  isValidMonthKey,
  lastDayOfMonth,
  monthOf,
  startOfWeek,
  weekday,
} from '../src/lib/dates';

function dates(week: CalendarWeek): string[] {
  return week.map((d) => d.date);
}

/** Every row is 7 consecutive days starting on Sunday, and every day of the month appears once. */
function expectWellFormed(month: string, weeks: CalendarWeek[]) {
  const all = weeks.flat();
  for (const week of weeks) {
    expect(week).toHaveLength(7);
    expect(weekday(week[0].date)).toBe(0);
  }
  for (let i = 1; i < all.length; i++) expect(diffDays(all[i - 1].date, all[i].date)).toBe(1);
  const inMonth = all.filter((d) => d.inMonth).map((d) => d.date);
  expect(inMonth).toHaveLength(daysInMonth(month));
  expect(inMonth[0]).toBe(firstDayOfMonth(month));
  expect(inMonth[inMonth.length - 1]).toBe(lastDayOfMonth(month));
  for (const d of all) expect(d.inMonth).toBe(monthOf(d.date) === month);
}

describe('month keys', () => {
  it('validates YYYY-MM', () => {
    expect(isValidMonthKey('2026-12')).toBe(true);
    expect(isValidMonthKey('2026-01')).toBe(true);
    expect(isValidMonthKey('2026-13')).toBe(false);
    expect(isValidMonthKey('2026-00')).toBe(false);
    expect(isValidMonthKey('2026-1')).toBe(false);
    expect(isValidMonthKey('2026-12-05')).toBe(false);
    expect(isValidMonthKey(202612)).toBe(false);
  });

  it('steps across year boundaries', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-03', -15)).toBe('2024-12');
    expect(addMonths('2026-05', 0)).toBe('2026-05');
    expect(addMonths('2026-11', 14)).toBe('2028-01');
    expect(() => addMonths('2026-13', 1)).toThrow(RangeError);
  });

  it('knows month lengths, including leap years', () => {
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2024-02')).toBe(29);
    expect(daysInMonth('2100-02')).toBe(28);
    expect(daysInMonth('2000-02')).toBe(29);
    expect(daysInMonth('2026-04')).toBe(30);
    expect(daysInMonth('2026-12')).toBe(31);
    expect(lastDayOfMonth('2024-02')).toBe('2024-02-29');
    expect(monthOf('2026-12-05')).toBe('2026-12');
  });

  it('finds the start of the week (Sunday or Monday)', () => {
    expect(startOfWeek('2026-12-05')).toBe('2026-11-29'); // Sat → Sun before
    expect(startOfWeek('2026-11-29')).toBe('2026-11-29');
    expect(startOfWeek('2026-12-05', 1)).toBe('2026-11-30');
    expect(startOfWeek('2026-11-29', 1)).toBe('2026-11-23'); // Sunday belongs to the week before
    expect(startOfWeek('2027-01-01')).toBe('2026-12-27'); // across the year
  });

  it('formats months, full dates and week ranges', () => {
    expect(formatMonth('2026-12')).toBe('December 2026');
    expect(formatMonth('2027-01')).toBe('January 2027');
    expect(formatFullDate('2026-12-05')).toBe('Saturday, December 5, 2026');
    expect(formatDayRange('2026-11-29', '2026-12-05')).toBe('Nov 29 – Dec 5');
    expect(formatDayRange('2026-12-06', '2026-12-12')).toBe('Dec 6 – 12');
    expect(formatDayRange('2026-12-27', '2027-01-02')).toBe('Dec 27 – Jan 2');
  });
});

describe('monthGrid', () => {
  it('pads December 2026 with the neighbouring months (5 weeks, Sunday first)', () => {
    const weeks = monthGrid('2026-12');
    expect(weeks).toHaveLength(5);
    expect(dates(weeks[0])).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(weeks[0][1].inMonth).toBe(false);
    expect(weeks[0][2].inMonth).toBe(true);
    expect(dates(weeks[4]).slice(-2)).toEqual(['2027-01-01', '2027-01-02']);
    expect(gridRange(weeks)).toEqual({ from: '2026-11-29', to: '2027-01-02' });
    expectWellFormed('2026-12', weeks);
  });

  it('needs only 4 rows for a 28-day February starting on Sunday', () => {
    const weeks = monthGrid('2026-02');
    expect(weeks).toHaveLength(4);
    expect(gridRange(weeks)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(weeks.flat().every((d) => d.inMonth)).toBe(true);
    expectWellFormed('2026-02', weeks);
  });

  it('uses 6 rows when the month needs them (May 2026)', () => {
    const weeks = monthGrid('2026-05');
    expect(weeks).toHaveLength(6);
    expect(gridRange(weeks)).toEqual({ from: '2026-04-26', to: '2026-06-06' });
    expectWellFormed('2026-05', weeks);
  });

  it('is unaffected by DST changes (Mar 8 and Nov 1, 2026 in New York)', () => {
    const march = monthGrid('2026-03');
    expectWellFormed('2026-03', march);
    expect(dates(march[1])).toContain('2026-03-08');
    expect(dates(march[1])[0]).toBe('2026-03-08');
    const november = monthGrid('2026-11');
    expectWellFormed('2026-11', november);
    expect(november[0][0].date).toBe('2026-11-01');
    expect(gridRange(november)).toEqual({ from: '2026-11-01', to: '2026-12-05' });
  });

  it('crosses year boundaries (January 2027, leap February 2024)', () => {
    const jan = monthGrid('2027-01');
    expect(jan[0][0].date).toBe('2026-12-27');
    expectWellFormed('2027-01', jan);
    expectWellFormed('2024-02', monthGrid('2024-02'));
  });

  it('can start weeks on Monday', () => {
    const weeks = monthGrid('2026-12', 1);
    expect(weeks[0][0].date).toBe('2026-11-30');
    expect(weekday(weeks[0][0].date)).toBe(1);
    expect(weeks[weeks.length - 1][6].date).toBe('2027-01-03');
  });

  it('labels the weekday columns', () => {
    expect(weekdayLabels().map((d) => d.short)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    expect(weekdayLabels()[0].long).toBe('Sunday');
    expect(weekdayLabels(1)[0].long).toBe('Monday');
  });
});

describe('dayStatus', () => {
  it('separates no log, under (or at) goal and over goal', () => {
    expect(dayStatus(undefined, 2000)).toBe('none');
    expect(dayStatus(0, 2000)).toBe('under'); // logged, even at 0 cal
    expect(dayStatus(1500, 2000)).toBe('under');
    expect(dayStatus(2000, 2000)).toBe('under'); // exactly on goal is not over
    expect(dayStatus(2001, 2000)).toBe('over');
  });
});

describe('weeklyAverages', () => {
  it('averages over logged days only, using whole weeks across month edges', () => {
    const weeks = monthGrid('2026-12');
    const totals = new Map([
      ['2026-11-29', 1000], // previous month, same week row
      ['2026-12-01', 2000],
      ['2026-12-03', 2400],
      ['2026-12-10', 1800],
      ['2027-01-02', 1500], // next month, last row
    ]);
    const avgs = weeklyAverages(weeks, totals);
    expect(avgs).toHaveLength(5);
    expect(avgs[0]).toEqual({
      from: '2026-11-29',
      to: '2026-12-05',
      loggedDays: 3,
      average: (1000 + 2000 + 2400) / 3,
    });
    expect(avgs[1]).toMatchObject({ loggedDays: 1, average: 1800 });
    expect(avgs[2]).toMatchObject({ loggedDays: 0, average: null });
    expect(avgs[4]).toMatchObject({ from: '2026-12-27', to: '2027-01-02', average: 1500 });
  });

  it('counts a 0-calorie logged day', () => {
    const weeks = monthGrid('2026-02');
    const avgs = weeklyAverages(
      weeks,
      new Map([
        ['2026-02-01', 0],
        ['2026-02-02', 2000],
      ]),
    );
    expect(avgs[0]).toMatchObject({ loggedDays: 2, average: 1000 });
  });
});

describe('getDayTotals', () => {
  const entry = (date: string, caloriesPerUnit: number, quantity = 1) =>
    addLogEntry({ date, name: 'x', caloriesPerUnit, quantity, sourceType: 'quick' });

  it('sums each day in the range (inclusive) and leaves out unlogged days', async () => {
    await entry('2026-11-28', 999); // before the range
    await entry('2026-11-29', 500); // first day
    await entry('2026-12-05', 300);
    await entry('2026-12-05', 100.4, 2); // rounded per entry, like dayTotal: 201
    await entry('2026-12-06', 0);
    await entry('2027-01-02', 700); // last day
    await entry('2027-01-03', 999); // after the range

    const totals = await getDayTotals('2026-11-29', '2027-01-02');
    expect([...totals.entries()].sort()).toEqual([
      ['2026-11-29', 500],
      ['2026-12-05', 501],
      ['2026-12-06', 0],
      ['2027-01-02', 700],
    ]);
    expect(totals.has('2026-12-01')).toBe(false);
  });

  it('returns an empty map for an empty or reversed range and refuses bad keys', async () => {
    expect((await getDayTotals('2026-12-01', '2026-12-31')).size).toBe(0);
    await entry('2026-12-05', 300);
    expect((await getDayTotals('2026-12-31', '2026-12-01')).size).toBe(0);
    await expect(getDayTotals('2026-12', '2026-12-31')).rejects.toThrow(RangeError);
  });
});
