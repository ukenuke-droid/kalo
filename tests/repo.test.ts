import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, QUICK_ADD_NAME, SCHEMA_VERSION } from '../src/db/model';
import {
  addLogEntry,
  clearAllData,
  deleteLogEntry,
  getDayTotal,
  getSettings,
  getSettingsState,
  listEntriesForDate,
  newId,
  restoreLogEntry,
  saveSettings,
  updateLogEntry,
} from '../src/db/repo';
import { db } from '../src/db/schema';

describe('schema', () => {
  it('defines every table from the data model in version 1', () => {
    expect(db.verno).toBe(SCHEMA_VERSION);
    expect(db.tables.map((t) => t.name).sort()).toEqual([
      'foods',
      'logEntries',
      'recipes',
      'settings',
      'weights',
    ]);
    expect(db.logEntries.schema.indexes.map((i) => i.name)).toContain('date');
    const weightDate = db.weights.schema.indexes.find((i) => i.name === 'date');
    expect(weightDate?.unique).toBe(true);
  });

  it('allows only one weight entry per date', async () => {
    const base = { weightLb: 180, createdAt: new Date().toISOString() };
    await db.weights.add({ id: 'a', date: '2026-12-05', ...base });
    await expect(db.weights.add({ id: 'b', date: '2026-12-05', ...base })).rejects.toThrow();
  });
});

describe('newId', () => {
  it('makes distinct UUID-shaped ids', () => {
    const a = newId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newId()).not.toBe(a);
  });
});

describe('settings', () => {
  it('starts in first-run with the defaults', async () => {
    const state = await getSettingsState();
    expect(state.firstRun).toBe(true);
    expect(state.settings).toEqual(DEFAULT_SETTINGS);
    expect(state.settings.dailyCalorieGoal).toBe(2000);
    expect(state.settings.showMeals).toBe(false);
  });

  it('saving (even with no changes, i.e. "skip") ends first run', async () => {
    await saveSettings();
    const state = await getSettingsState();
    expect(state.firstRun).toBe(false);
    expect(state.settings.dailyCalorieGoal).toBe(2000);
  });

  it('merges updates into the stored row', async () => {
    await saveSettings({ dailyCalorieGoal: 1800 });
    await saveSettings({ showMeals: true });
    expect(await getSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      dailyCalorieGoal: 1800,
      showMeals: true,
    });
    expect(await db.settings.count()).toBe(1);
  });

  it('refuses an out-of-range goal', async () => {
    await expect(saveSettings({ dailyCalorieGoal: 50 })).rejects.toThrow(RangeError);
    expect((await getSettingsState()).firstRun).toBe(true);
  });
});

describe('log entries', () => {
  it('adds a quick entry with ids, timestamps and defaults', async () => {
    const entry = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 250, name: '  Toast ' });
    expect(entry).toMatchObject({
      date: '2026-12-05',
      sourceType: 'quick',
      name: 'Toast',
      caloriesPerUnit: 250,
      quantity: 1,
    });
    expect(entry.id).toBeTruthy();
    expect(entry.createdAt).toBe(entry.updatedAt);
    expect(entry).not.toHaveProperty('meal');
    expect(await db.logEntries.get(entry.id)).toEqual(entry);
  });

  it('names an unnamed entry "Quick add"', async () => {
    const entry = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 120, name: '   ' });
    expect(entry.name).toBe(QUICK_ADD_NAME);
  });

  it('validates calories, quantity, date and meal', async () => {
    const ok = { date: '2026-12-05', caloriesPerUnit: 100 };
    await expect(addLogEntry({ ...ok, caloriesPerUnit: -1 })).rejects.toThrow(RangeError);
    await expect(addLogEntry({ ...ok, caloriesPerUnit: 10001 })).rejects.toThrow(RangeError);
    await expect(addLogEntry({ ...ok, quantity: 0 })).rejects.toThrow(RangeError);
    await expect(addLogEntry({ ...ok, caloriesPerUnit: 600, quantity: 20 })).rejects.toThrow(
      RangeError,
    );
    await expect(addLogEntry({ ...ok, date: '2026-02-30' })).rejects.toThrow(RangeError);
    // @ts-expect-error — not a meal
    await expect(addLogEntry({ ...ok, meal: 'brunch' })).rejects.toThrow(RangeError);
    expect(await db.logEntries.count()).toBe(0);
  });

  it('lists one day in the order logged and totals it', async () => {
    const a = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 300 });
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 999 });
    const b = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 105, quantity: 1.5 });
    await addLogEntry({ date: '2026-12-06', caloriesPerUnit: 999 });

    const day = await listEntriesForDate('2026-12-05');
    expect(day.map((e) => e.id)).toEqual([a.id, b.id]);
    expect(await getDayTotal('2026-12-05')).toBe(458); // 300 + round(157.5)
    expect(await getDayTotal('2026-12-07')).toBe(0);
  });

  it('updates fields and bumps updatedAt', async () => {
    const entry = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 200, meal: 'lunch' });
    await new Promise((r) => setTimeout(r, 5));
    const next = await updateLogEntry(entry.id, { quantity: 2, name: 'Soup', meal: 'dinner' });
    expect(next).toMatchObject({
      quantity: 2,
      name: 'Soup',
      meal: 'dinner',
      createdAt: entry.createdAt,
    });
    expect(next.updatedAt > entry.updatedAt).toBe(true);
    expect(await getDayTotal('2026-12-05')).toBe(400);
  });

  it('can clear the meal and blank the name', async () => {
    const entry = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 200, meal: 'lunch' });
    const next = await updateLogEntry(entry.id, { meal: undefined, name: '' });
    expect(next).not.toHaveProperty('meal');
    expect(next.name).toBe(QUICK_ADD_NAME);
  });

  it('rejects invalid updates and leaves the entry unchanged', async () => {
    const entry = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 200 });
    await expect(updateLogEntry(entry.id, { quantity: -1 })).rejects.toThrow(RangeError);
    expect(await db.logEntries.get(entry.id)).toEqual(entry);
    await expect(updateLogEntry('missing', { quantity: 1 })).rejects.toThrow();
  });

  it('deletes, then restores in the same place for Undo', async () => {
    const a = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 100 });
    const b = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 200 });
    const c = await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 300 });

    const deleted = await deleteLogEntry(b.id);
    expect(deleted).toEqual(b);
    expect((await listEntriesForDate('2026-12-05')).map((e) => e.id)).toEqual([a.id, c.id]);
    expect(await getDayTotal('2026-12-05')).toBe(400);

    await restoreLogEntry(deleted!);
    expect((await listEntriesForDate('2026-12-05')).map((e) => e.id)).toEqual([a.id, b.id, c.id]);
    expect(await getDayTotal('2026-12-05')).toBe(600);

    expect(await deleteLogEntry('missing')).toBeUndefined();
  });

  it('clearAllData empties every table', async () => {
    await saveSettings({ dailyCalorieGoal: 1900 });
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 100 });
    await clearAllData();
    expect(await db.logEntries.count()).toBe(0);
    expect((await getSettingsState()).firstRun).toBe(true);
  });
});
