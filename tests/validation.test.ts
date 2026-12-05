import { describe, expect, it } from 'vitest';
import { mealForTime } from '../src/lib/meals';
import {
  checkCalories,
  checkGoal,
  checkQuantity,
  entryTotalError,
  parseNumber,
} from '../src/lib/validation';

describe('parseNumber', () => {
  it('reads plain, decimal and thousands-separated numbers', () => {
    expect(parseNumber('250')).toBe(250);
    expect(parseNumber(' 250 ')).toBe(250);
    expect(parseNumber('1,200')).toBe(1200);
    expect(parseNumber('10,000')).toBe(10000);
    expect(parseNumber('1.5')).toBe(1.5);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('2.')).toBe(2);
    expect(parseNumber('0,5')).toBe(0.5);
  });

  it('returns null for blank or unreadable input', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('   ')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('-5')).toBeNull();
    expect(parseNumber('1e3')).toBeNull();
    expect(parseNumber('1.2.3')).toBeNull();
    expect(parseNumber('12abc')).toBeNull();
  });
});

describe('field checks', () => {
  it('calories: 0–10000', () => {
    expect(checkCalories('0')).toEqual({ ok: true, value: 0 });
    expect(checkCalories('10000')).toEqual({ ok: true, value: 10000 });
    expect(checkCalories('250.5')).toEqual({ ok: true, value: 250.5 });
    expect(checkCalories('')).toMatchObject({ ok: false });
    expect(checkCalories('lots')).toMatchObject({ ok: false });
    expect(checkCalories('10001')).toMatchObject({ ok: false });
  });

  it('quantity: more than 0', () => {
    expect(checkQuantity('1')).toEqual({ ok: true, value: 1 });
    expect(checkQuantity('0.25')).toEqual({ ok: true, value: 0.25 });
    expect(checkQuantity('0')).toMatchObject({ ok: false });
    expect(checkQuantity('')).toMatchObject({ ok: false });
  });

  it('goal: 500–10000, rounded to whole calories', () => {
    expect(checkGoal('1800')).toEqual({ ok: true, value: 1800 });
    expect(checkGoal('1,850.4')).toEqual({ ok: true, value: 1850 });
    expect(checkGoal('499')).toMatchObject({ ok: false });
    expect(checkGoal('10001')).toMatchObject({ ok: false });
    expect(checkGoal('')).toMatchObject({ ok: false });
  });

  it('caps one entry at 10,000 calories in total', () => {
    expect(entryTotalError(500, 20)).toBeNull(); // exactly 10,000
    expect(entryTotalError(500, 20.01)).toMatch(/10,000/); // 10,005
    expect(entryTotalError(0, 1000)).toBeNull();
  });
});

describe('mealForTime', () => {
  const at = (h: number, m = 0) => mealForTime(new Date(2026, 11, 5, h, m));

  it('picks a meal from the time of day', () => {
    expect(at(7)).toBe('breakfast');
    expect(at(10, 59)).toBe('breakfast');
    expect(at(11)).toBe('lunch');
    expect(at(14, 59)).toBe('lunch');
    expect(at(15, 30)).toBe('snack');
    expect(at(17)).toBe('dinner');
    expect(at(20, 59)).toBe('dinner');
    expect(at(22)).toBe('snack');
    expect(at(2)).toBe('snack');
  });
});
