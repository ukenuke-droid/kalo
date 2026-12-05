import { describe, expect, it } from 'vitest';
import {
  addDays,
  diffDays,
  formatDate,
  formatDayLabel,
  isValidDateKey,
  msUntilNextDay,
  parseDateKey,
  toDateKey,
  todayKey,
} from '../src/lib/dates';

const HOUR = 60 * 60 * 1000;

describe('test timezone', () => {
  it('runs in America/New_York (pinned in vite.config.ts)', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York');
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300); // EST
    expect(new Date(2026, 6, 15).getTimezoneOffset()).toBe(240); // EDT
  });
});

describe('toDateKey / todayKey', () => {
  it('formats the local calendar day with zero padding', () => {
    expect(toDateKey(new Date(2026, 0, 5, 9, 30))).toBe('2026-01-05');
    expect(todayKey(new Date(2026, 11, 31, 12))).toBe('2026-12-31');
  });

  it('switches exactly at local midnight', () => {
    expect(toDateKey(new Date(2026, 11, 5, 23, 59, 59, 999))).toBe('2026-12-05');
    expect(toDateKey(new Date(2026, 11, 6, 0, 0, 0, 0))).toBe('2026-12-06');
  });

  it('uses the local day, not the UTC day', () => {
    // 03:00 UTC on Dec 6 is still 10 pm on Dec 5 in New York.
    const lateEvening = new Date('2026-12-06T03:00:00Z');
    expect(lateEvening.toISOString().slice(0, 10)).toBe('2026-12-06');
    expect(toDateKey(lateEvening)).toBe('2026-12-05');
    // 04:59 UTC Jan 1 = 11:59 pm Dec 31 local.
    expect(toDateKey(new Date('2027-01-01T04:59:00Z'))).toBe('2026-12-31');
    expect(toDateKey(new Date('2027-01-01T05:00:00Z'))).toBe('2027-01-01');
  });

  it('keeps the right day through the DST changes', () => {
    // Spring forward: Mar 8 2026, 2:00 → 3:00.
    expect(toDateKey(new Date(2026, 2, 8, 0, 30))).toBe('2026-03-08');
    expect(toDateKey(new Date(2026, 2, 8, 3, 30))).toBe('2026-03-08');
    expect(toDateKey(new Date(2026, 2, 8, 23, 59))).toBe('2026-03-08');
    // Fall back: Nov 1 2026, 2:00 → 1:00 (1:30 happens twice).
    expect(toDateKey(new Date('2026-11-01T05:30:00Z'))).toBe('2026-11-01'); // first 1:30 (EDT)
    expect(toDateKey(new Date('2026-11-01T06:30:00Z'))).toBe('2026-11-01'); // second 1:30 (EST)
    expect(toDateKey(new Date(2026, 10, 1, 23, 59))).toBe('2026-11-01');
  });
});

describe('isValidDateKey / parseDateKey', () => {
  it('accepts real days only', () => {
    expect(isValidDateKey('2026-12-05')).toBe(true);
    expect(isValidDateKey('2028-02-29')).toBe(true);
    expect(isValidDateKey('2026-02-29')).toBe(false);
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidDateKey('2026-13-01')).toBe(false);
    expect(isValidDateKey('2026-2-3')).toBe(false);
    expect(isValidDateKey('2026-12-05T00:00')).toBe(false);
    expect(isValidDateKey('')).toBe(false);
    expect(isValidDateKey(undefined)).toBe(false);
  });

  it('parses to local noon on that day', () => {
    const d = parseDateKey('2026-03-08');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 2, 8, 12]);
    expect(toDateKey(parseDateKey('2026-11-01'))).toBe('2026-11-01');
  });

  it('throws on an invalid key', () => {
    expect(() => parseDateKey('nope')).toThrow(RangeError);
  });
});

describe('addDays', () => {
  it('moves across month, year and leap-day boundaries', () => {
    expect(addDays('2026-12-05', 1)).toBe('2026-12-06');
    expect(addDays('2026-12-05', -1)).toBe('2026-12-04');
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-12-05', 0)).toBe('2026-12-05');
    expect(addDays('2026-12-05', 30)).toBe('2027-01-04');
  });

  it('steps one calendar day at a time across DST changes', () => {
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-03-09', -1)).toBe('2026-03-08');
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2026-11-02', -1)).toBe('2026-11-01');
    // A whole year of single steps lands exactly a year later.
    let key = '2026-01-01';
    for (let i = 0; i < 365; i++) key = addDays(key, 1);
    expect(key).toBe('2027-01-01');
  });
});

describe('diffDays', () => {
  it('counts whole days, including across DST changes', () => {
    expect(diffDays('2026-12-05', '2026-12-05')).toBe(0);
    expect(diffDays('2026-12-05', '2026-12-04')).toBe(-1);
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2);
    expect(diffDays('2026-10-31', '2026-11-02')).toBe(2);
    expect(diffDays('2026-01-01', '2027-01-01')).toBe(365);
  });
});

describe('msUntilNextDay', () => {
  it('is 24 h on a normal day', () => {
    expect(msUntilNextDay(new Date(2026, 11, 5, 0, 0))).toBe(24 * HOUR);
    expect(msUntilNextDay(new Date(2026, 11, 5, 23, 59, 59))).toBe(1000);
  });

  it('is 23 h on spring-forward day and 25 h on fall-back day', () => {
    expect(msUntilNextDay(new Date(2026, 2, 8, 0, 0))).toBe(23 * HOUR);
    expect(msUntilNextDay(new Date(2026, 10, 1, 0, 0))).toBe(25 * HOUR);
  });

  it('always lands on the next local midnight', () => {
    for (const start of [new Date(2026, 2, 8, 1, 59), new Date(2026, 10, 1, 1, 30)]) {
      const next = new Date(start.getTime() + msUntilNextDay(start));
      expect([next.getHours(), next.getMinutes()]).toEqual([0, 0]);
      expect(toDateKey(next)).toBe(addDays(toDateKey(start), 1));
    }
  });
});

describe('labels', () => {
  const today = '2026-12-05'; // a Saturday

  it('uses relative words for nearby days', () => {
    expect(formatDayLabel('2026-12-05', today)).toBe('Today');
    expect(formatDayLabel('2026-12-04', today)).toBe('Yesterday');
    expect(formatDayLabel('2026-12-06', today)).toBe('Tomorrow');
  });

  it('formats other days with weekday, and adds the year outside this year', () => {
    expect(formatDayLabel('2026-12-03', today)).toBe('Thu, Dec 3');
    expect(formatDate('2026-12-05', today)).toBe('Sat, Dec 5');
    expect(formatDayLabel('2025-12-31', today)).toBe('Dec 31, 2025');
    expect(formatDayLabel('2027-01-02', today)).toBe('Jan 2, 2027');
  });

  it('treats the day before New Year as yesterday across the year boundary', () => {
    expect(formatDayLabel('2026-12-31', '2027-01-01')).toBe('Yesterday');
  });
});
