import { describe, expect, it } from 'vitest';
import {
  dayTotal,
  entryCalories,
  formatCalories,
  formatQuantity,
  formatServings,
  summarizeDay,
} from '../src/lib/calories';

describe('entryCalories', () => {
  it('is caloriesPerUnit × quantity, rounded', () => {
    expect(entryCalories({ caloriesPerUnit: 250, quantity: 1 })).toBe(250);
    expect(entryCalories({ caloriesPerUnit: 105, quantity: 1.5 })).toBe(158); // 157.5 rounds up
    expect(entryCalories({ caloriesPerUnit: 90, quantity: 0.5 })).toBe(45);
    expect(entryCalories({ caloriesPerUnit: 120, quantity: 1 / 3 })).toBe(40);
    expect(entryCalories({ caloriesPerUnit: 33.3, quantity: 3 })).toBe(100); // 99.9
    expect(entryCalories({ caloriesPerUnit: 0, quantity: 4 })).toBe(0);
  });
});

describe('dayTotal', () => {
  it('sums rounded entries so the rows add up to the total', () => {
    const lines = [
      { caloriesPerUnit: 100.4, quantity: 1 }, // 100
      { caloriesPerUnit: 100.4, quantity: 1 }, // 100
      { caloriesPerUnit: 100.4, quantity: 1 }, // 100 (unrounded sum would be 301.2)
    ];
    expect(dayTotal(lines)).toBe(300);
  });

  it('is 0 for an empty day', () => {
    expect(dayTotal([])).toBe(0);
  });
});

describe('summarizeDay', () => {
  it('reports remaining while under the goal', () => {
    expect(summarizeDay(1240, 2000)).toEqual({
      eaten: 1240,
      goal: 2000,
      remaining: 760,
      over: 0,
      progress: 0.62,
    });
  });

  it('is exactly at goal with nothing remaining and nothing over', () => {
    expect(summarizeDay(2000, 2000)).toMatchObject({ remaining: 0, over: 0, progress: 1 });
  });

  it('reports over-by and caps progress at 1', () => {
    expect(summarizeDay(2250, 2000)).toMatchObject({ remaining: 0, over: 250, progress: 1 });
  });

  it('handles an empty day and a zero goal', () => {
    expect(summarizeDay(0, 2000)).toMatchObject({ remaining: 2000, over: 0, progress: 0 });
    expect(summarizeDay(0, 0).progress).toBe(0);
    expect(summarizeDay(10, 0).progress).toBe(1);
  });
});

describe('formatting', () => {
  it('shows whole calories with separators', () => {
    expect(formatCalories(1240)).toBe('1,240');
    expect(formatCalories(1240.6)).toBe('1,241');
    expect(formatCalories(0)).toBe('0');
    expect(formatCalories(10000)).toBe('10,000');
  });

  it('shows quantities with at most two decimals', () => {
    expect(formatQuantity(1)).toBe('1');
    expect(formatQuantity(0.5)).toBe('0.5');
    expect(formatQuantity(1 / 3)).toBe('0.33');
    expect(formatServings(1)).toBe('1 serving');
    expect(formatServings(2)).toBe('2 servings');
    expect(formatServings(0.5)).toBe('0.5 servings');
  });
});
