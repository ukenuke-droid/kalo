/* eslint-disable @typescript-eslint/no-explicit-any -- these tests poke at raw backup JSON. */
import { describe, expect, it } from 'vitest';
import type { Food, LogEntry, Recipe, Settings, WeightEntry } from '../src/db/model';
import {
  addLogEntry,
  archiveFood,
  clearAllData,
  createFood,
  createRecipe,
  exportAllData,
  getDataSummary,
  getSettingsState,
  importBackup,
  logFood,
  logRecipe,
  markBackedUp,
  saveSettings,
  snoozeBackupNudge,
  upsertWeight,
} from '../src/db/repo';
import { db } from '../src/db/schema';
import {
  BACKUP_ERRORS,
  BACKUP_VERSION,
  buildBackup,
  csvField,
  daysSinceBackup,
  describeMerge,
  describeSummary,
  lastBackupText,
  logEntriesCsv,
  mergeBackupData,
  parseBackup,
  serializeBackup,
  shouldNudgeBackup,
  snoozeUntil,
  summarizeData,
  weightsCsv,
  type BackupData,
  type BackupFile,
} from '../src/lib/backup';

const AT = '2026-12-05T15:00:00.000Z';

/** A phone with a bit of everything, including the awkward cases. */
async function seed() {
  await saveSettings({ dailyCalorieGoal: 1800, goalWeightLb: 175, showMeals: true });
  const yogurt = await createFood({
    name: 'Greek yogurt',
    calories: 120,
    servingLabel: '1 cup',
    favorite: true,
  });
  const chips = await createFood({ name: 'Chips, "salted"', calories: 160 });
  await archiveFood(chips.id);
  const chili = await createRecipe({
    name: 'Turkey chili',
    servings: 6,
    servingLabel: '1 bowl',
    notes: 'Line one\nLine two',
    ingredients: [
      { foodId: yogurt.id, name: 'Greek yogurt', calories: 120, quantity: 2.5 },
      { name: 'Ground turkey', calories: 170, quantity: 4 },
    ],
  });
  await logFood(yogurt.id, { date: '2026-12-04', meal: 'breakfast' });
  await logRecipe(chili.id, { date: '2026-12-04', quantity: 0.5, meal: 'dinner' });
  await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 300 });
  await addLogEntry({
    date: '2026-12-05',
    caloriesPerUnit: 250,
    name: 'Toast, butter',
    meal: 'snack',
  });
  await upsertWeight({ date: '2026-12-03', weightLb: 182.4, note: 'after run' });
  await upsertWeight({ date: '2026-12-05', weightLb: 181.9 });
  // A weigh-in from before M5 added updatedAt.
  await db.weights.add({
    id: 'old-weight',
    date: '2026-11-20',
    weightLb: 185,
    createdAt: '2026-11-20T12:00:00.000Z',
  });
}

function emptyData(): BackupData {
  return { foods: [], recipes: [], logEntries: [], weights: [] };
}

function food(id: string, updatedAt: string, patch: Partial<Food> = {}): Food {
  return {
    id,
    name: id,
    calories: 100,
    favorite: false,
    useCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    archived: false,
    ...patch,
  };
}

function weight(
  id: string,
  date: string,
  weightLb: number,
  stamps: Partial<WeightEntry>,
): WeightEntry {
  return { id, date, weightLb, createdAt: '2026-01-01T00:00:00.000Z', ...stamps };
}

function fileWith(data: Partial<BackupData>): BackupFile {
  return buildBackup({ ...emptyData(), ...data }, AT, 'test');
}

describe('export → wipe → import (the M6 done criterion)', () => {
  it('restores every table identically', async () => {
    await seed();
    const file = buildBackup(await exportAllData(), AT, '0.6.0');
    await markBackedUp(AT);
    const before = await exportAllData();
    const text = serializeBackup(file);

    await clearAllData();
    expect((await getSettingsState()).firstRun).toBe(true);
    expect(await getDataSummary()).toEqual({
      foods: 0,
      recipes: 0,
      logDays: 0,
      logEntries: 0,
      weights: 0,
    });

    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await importBackup(parsed.file, 'replace');

    const after = await exportAllData();
    expect(after).toStrictEqual(before);
    // Spot checks on the awkward bits.
    expect(after.foods).toHaveLength(2);
    expect(after.foods.find((f) => f.archived)?.name).toBe('Chips, "salted"');
    expect(after.recipes[0].notes).toBe('Line one\nLine two');
    expect(after.logEntries.find((e) => e.sourceType === 'recipe')?.caloriesPerUnit).toBe(
      (120 * 2.5 + 170 * 4) / 6,
    );
    expect(after.weights.find((w) => w.id === 'old-weight')).toStrictEqual({
      id: 'old-weight',
      date: '2026-11-20',
      weightLb: 185,
      createdAt: '2026-11-20T12:00:00.000Z',
    });
    expect(after.settings).toMatchObject({
      dailyCalorieGoal: 1800,
      goalWeightLb: 175,
      showMeals: true,
      lastBackupAt: AT,
    });
    expect((await getSettingsState()).firstRun).toBe(false);
  });

  it('keeps the file small but readable JSON with format, version and time', async () => {
    await seed();
    const json = JSON.parse(serializeBackup(buildBackup(await exportAllData(), AT, '0.6.0')));
    expect(json).toMatchObject({
      format: 'kalo-backup',
      version: BACKUP_VERSION,
      exportedAt: AT,
      appVersion: '0.6.0',
    });
    expect(Object.keys(json.data).sort()).toEqual([
      'foods',
      'logEntries',
      'recipes',
      'settings',
      'weights',
    ]);
  });

  it('Replace all removes what the file doesn’t have', async () => {
    await seed();
    const file = fileWith({ foods: [food('only-food', AT)] });
    await importBackup(file, 'replace');
    const after = await exportAllData();
    expect(after.foods.map((f) => f.id)).toEqual(['only-food']);
    expect(after.logEntries).toEqual([]);
    expect(after.weights).toEqual([]);
    // The file had no settings: this phone's are kept.
    expect(after.settings?.dailyCalorieGoal).toBe(1800);
  });

  it('never imports partly: a failing write leaves everything as it was', async () => {
    await seed();
    const before = await exportAllData();
    // Two rows with the same id slip past parseBackup only if built by hand; the write fails.
    const dup = fileWith({ foods: [food('dup', AT), food('dup', AT)] });
    await expect(importBackup(dup, 'replace')).rejects.toThrow();
    // A value IndexedDB can't store, after some good rows were already written.
    const unstorable = fileWith({
      foods: [food('ok', AT), food('bad', AT, { name: (() => 'x') as unknown as string })],
    });
    await expect(importBackup(unstorable, 'merge')).rejects.toThrow();
    await expect(importBackup(unstorable, 'replace')).rejects.toThrow();
    expect(await exportAllData()).toStrictEqual(before);
  });

  it('a restore on a fresh phone (first run) brings the settings too', async () => {
    const file = fileWith({ foods: [food('a', AT)] });
    file.data.settings = {
      id: 'singleton',
      dailyCalorieGoal: 2200,
      showMeals: false,
      schemaVersion: 1,
    };
    await importBackup(file, 'merge');
    const state = await getSettingsState();
    expect(state.firstRun).toBe(false);
    expect(state.settings.dailyCalorieGoal).toBe(2200);
  });
});

describe('merge', () => {
  const OLD = '2026-12-01T10:00:00.000Z';
  const NEW = '2026-12-04T10:00:00.000Z';

  it('newer updatedAt wins, older loses, ties keep this phone’s copy', () => {
    const current: BackupData = {
      ...emptyData(),
      foods: [
        food('a', OLD, { name: 'A here' }),
        food('b', NEW, { name: 'B here' }),
        food('c', OLD, { name: 'C here' }),
      ],
    };
    const incoming: BackupData = {
      ...emptyData(),
      foods: [
        food('a', NEW, { name: 'A file' }),
        food('b', OLD, { name: 'B file' }),
        food('c', OLD, { name: 'C file' }),
        food('d', OLD, { name: 'D file' }),
      ],
    };
    const { data, stats } = mergeBackupData(current, incoming);
    const names = Object.fromEntries(data.foods.map((f) => [f.id, f.name]));
    expect(names).toEqual({ a: 'A file', b: 'B here', c: 'C here', d: 'D file' });
    expect(stats).toEqual({ added: 1, updated: 1 });
  });

  it('applies the same rule to recipes and log entries', () => {
    const entry = (id: string, updatedAt: string, name: string): LogEntry => ({
      id,
      date: '2026-12-04',
      sourceType: 'quick',
      name,
      caloriesPerUnit: 100,
      quantity: 1,
      createdAt: OLD,
      updatedAt,
    });
    const recipe = (id: string, updatedAt: string, servings: number): Recipe => ({
      id,
      name: 'Chili',
      ingredients: [],
      servings,
      favorite: false,
      useCount: 0,
      createdAt: OLD,
      updatedAt,
      archived: false,
    });
    const { data, stats } = mergeBackupData(
      { ...emptyData(), logEntries: [entry('e1', OLD, 'old')], recipes: [recipe('r1', NEW, 6)] },
      {
        ...emptyData(),
        logEntries: [entry('e1', NEW, 'new'), entry('e2', OLD, 'other')],
        recipes: [recipe('r1', OLD, 4)],
      },
    );
    expect(data.logEntries.map((e) => e.name).sort()).toEqual(['new', 'other']);
    expect(data.recipes[0].servings).toBe(6);
    expect(stats).toEqual({ added: 1, updated: 1 });
  });

  it('matches weigh-ins by date, not id', () => {
    const current = {
      ...emptyData(),
      weights: [
        weight('here-1', '2026-12-01', 180, { updatedAt: OLD }),
        weight('here-2', '2026-12-02', 181, { updatedAt: NEW }),
      ],
    };
    const incoming = {
      ...emptyData(),
      weights: [
        weight('file-1', '2026-12-01', 179, { updatedAt: NEW }), // newer, same day → wins
        weight('file-2', '2026-12-02', 182, { updatedAt: OLD }), // older, same day → loses
        weight('file-3', '2026-12-03', 178, { updatedAt: OLD }), // new day → added
      ],
    };
    const { data, stats } = mergeBackupData(current, incoming);
    const byDate = Object.fromEntries(data.weights.map((w) => [w.date, [w.id, w.weightLb]]));
    expect(byDate).toEqual({
      '2026-12-01': ['file-1', 179],
      '2026-12-02': ['here-2', 181],
      '2026-12-03': ['file-3', 178],
    });
    expect(data.weights).toHaveLength(3);
    expect(stats).toEqual({ added: 1, updated: 1 });
  });

  it('uses createdAt for weigh-ins without updatedAt', () => {
    const current = {
      ...emptyData(),
      weights: [
        // No updatedAt, written Dec 1.
        weight('a', '2026-12-01', 180, { createdAt: OLD }),
        // Edited Dec 4.
        weight('b', '2026-12-02', 181, { createdAt: OLD, updatedAt: NEW }),
      ],
    };
    const incoming = {
      ...emptyData(),
      weights: [
        // No updatedAt but created later than this phone's → wins.
        weight('x', '2026-12-01', 179, { createdAt: NEW }),
        // No updatedAt, created before this phone's edit → loses.
        weight('y', '2026-12-02', 182, { createdAt: '2026-12-03T10:00:00.000Z' }),
      ],
    };
    const { data } = mergeBackupData(current, incoming);
    expect(data.weights.map((w) => w.id).sort()).toEqual(['b', 'x']);
  });

  it('keeps ids unique when a hand-edited file reuses an id on another day', () => {
    const { data } = mergeBackupData(
      { ...emptyData(), weights: [weight('same', '2026-12-01', 180, { updatedAt: OLD })] },
      { ...emptyData(), weights: [weight('same', '2026-12-02', 181, { updatedAt: NEW })] },
    );
    expect(data.weights).toEqual([weight('same', '2026-12-02', 181, { updatedAt: NEW })]);
  });

  it('keeps this phone’s settings; uses the file’s only when there are none', () => {
    const mine: Settings = {
      id: 'singleton',
      dailyCalorieGoal: 1800,
      showMeals: true,
      lastBackupAt: OLD,
      schemaVersion: 1,
    };
    const theirs: Settings = {
      id: 'singleton',
      dailyCalorieGoal: 2500,
      goalWeightLb: 160,
      showMeals: false,
      lastBackupAt: NEW,
      schemaVersion: 1,
    };
    expect(
      mergeBackupData({ ...emptyData(), settings: mine }, { ...emptyData(), settings: theirs }).data
        .settings,
    ).toEqual(mine);
    expect(
      mergeBackupData(emptyData(), { ...emptyData(), settings: theirs }).data.settings,
    ).toEqual(theirs);
  });

  it('merges into the database in one go (weights by date through the unique index)', async () => {
    await seed();
    const before = await exportAllData();
    const today = before.weights.find((w) => w.date === '2026-12-05')!;
    const yogurt = before.foods.find((f) => f.name === 'Greek yogurt')!;
    const file = fileWith({
      foods: [
        { ...yogurt, name: 'Greek yogurt (edited)', updatedAt: '2099-01-01T00:00:00.000Z' },
        food('new-food', AT),
      ],
      weights: [
        // Same date as this phone's, different id, newer → replaces it.
        weight('file-w', '2026-12-05', 180.2, { updatedAt: '2099-01-01T00:00:00.000Z' }),
        weight('file-w2', '2026-12-06', 180, { updatedAt: AT }),
      ],
    });
    file.data.settings = { ...before.settings!, dailyCalorieGoal: 3000 };

    const result = await importBackup(file, 'merge');
    expect(result.stats).toEqual({ added: 2, updated: 2 });

    const after = await exportAllData();
    expect(after.foods).toHaveLength(3);
    expect(after.foods.find((f) => f.id === yogurt.id)?.name).toBe('Greek yogurt (edited)');
    expect(after.weights.find((w) => w.date === '2026-12-05')?.id).toBe('file-w');
    expect(after.weights.some((w) => w.id === today.id)).toBe(false);
    expect(after.weights).toHaveLength(4);
    expect(after.logEntries).toStrictEqual(before.logEntries);
    expect(after.settings?.dailyCalorieGoal).toBe(1800);
  });

  it('describes the result', () => {
    expect(describeMerge({ added: 0, updated: 0 })).toBe(
      'Nothing new — this phone already had everything.',
    );
    expect(describeMerge({ added: 12, updated: 0 })).toBe('Merged backup: 12 added.');
    expect(describeMerge({ added: 1, updated: 3 })).toBe('Merged backup: 1 added, 3 updated.');
  });
});

describe('reading a file', () => {
  function textWith(mutate: (json: Record<string, unknown>) => void): string {
    const json = JSON.parse(
      serializeBackup(
        fileWith({
          foods: [food('a', AT)],
          weights: [weight('w', '2026-12-01', 180, {})],
        }),
      ),
    );
    mutate(json);
    return JSON.stringify(json);
  }

  it('accepts a good file', () => {
    const result = parseBackup(textWith(() => {}));
    expect(result.ok).toBe(true);
  });

  it('rejects files that aren’t Kalo backups', () => {
    expect(parseBackup('')).toEqual({ ok: false, error: BACKUP_ERRORS.empty });
    expect(parseBackup('not json {')).toEqual({ ok: false, error: BACKUP_ERRORS.notBackup });
    expect(parseBackup('[1,2]')).toEqual({ ok: false, error: BACKUP_ERRORS.notBackup });
    expect(parseBackup('{"format":"other-app"}')).toEqual({
      ok: false,
      error: BACKUP_ERRORS.notBackup,
    });
  });

  it('rejects a file from a newer version of Kalo', () => {
    expect(parseBackup(textWith((j) => (j.version = BACKUP_VERSION + 1)))).toEqual({
      ok: false,
      error: BACKUP_ERRORS.newer,
    });
  });

  it.each([
    ['a bad version', (j: Record<string, unknown>) => (j.version = 'one')],
    ['no data', (j: Record<string, unknown>) => delete j.data],
    ['no export time', (j: Record<string, unknown>) => delete j.exportedAt],
    ['a food without a name', (j: any) => (j.data.foods[0].name = '')],
    ['calories out of range', (j: any) => (j.data.foods[0].calories = 20000)],
    ['calories as text', (j: any) => (j.data.foods[0].calories = '100')],
    ['a missing flag', (j: any) => delete j.data.foods[0].archived],
    ['a bad timestamp', (j: any) => (j.data.foods[0].updatedAt = 'yesterday')],
    ['a weight out of range', (j: any) => (j.data.weights[0].weightLb = 9)],
    ['a bad date', (j: any) => (j.data.weights[0].date = '2026-13-40')],
    [
      'two weigh-ins on one day',
      (j: any) => j.data.weights.push({ ...j.data.weights[0], id: 'x' }),
    ],
    ['a duplicate id', (j: any) => j.data.foods.push(j.data.foods[0])],
    ['a list that isn’t a list', (j: any) => (j.data.recipes = {})],
    [
      'a bad log entry',
      (j: any) =>
        (j.data.logEntries = [
          {
            id: 'e',
            date: '2026-12-01',
            sourceType: 'quick',
            name: 'x',
            caloriesPerUnit: 100,
            quantity: 0,
            createdAt: AT,
            updatedAt: AT,
          },
        ]),
    ],
    ['an unknown meal', (j: any) => (j.data.logEntries = [{ meal: 'brunch' }])],
    ['a bad goal', (j: any) => (j.data.settings = { dailyCalorieGoal: 5, showMeals: false })],
  ])('rejects a file with %s, with one friendly message', (_label, mutate) => {
    expect(parseBackup(textWith(mutate as (j: Record<string, unknown>) => void))).toEqual({
      ok: false,
      error: BACKUP_ERRORS.damaged,
    });
  });

  it('drops unknown fields and treats missing lists as empty', () => {
    const result = parseBackup(
      textWith((j: any) => {
        j.data.foods[0].extra = 'ignored';
        delete j.data.recipes;
      }),
    );
    if (!result.ok) throw new Error(result.error);
    expect('extra' in result.file.data.foods[0]).toBe(false);
    expect(result.file.data.recipes).toEqual([]);
  });

  it('summarizes what’s in a file', () => {
    const data: BackupData = {
      foods: [food('a', AT), food('b', AT)],
      recipes: [],
      logEntries: [
        { id: '1', date: '2026-12-01' },
        { id: '2', date: '2026-12-01' },
        { id: '3', date: '2026-12-02' },
      ] as LogEntry[],
      weights: [weight('w', '2026-12-01', 180, {})],
    };
    const summary = summarizeData(data);
    expect(summary).toEqual({ foods: 2, recipes: 0, logDays: 2, logEntries: 3, weights: 1 });
    expect(describeSummary(summary)).toBe(
      'This file has 2 foods, 0 recipes, 2 log days and 1 weigh-in.',
    );
  });
});

describe('CSV', () => {
  it('escapes commas, quotes and line breaks', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a, b')).toBe('"a, b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
    expect(csvField('cr\rlf')).toBe('"cr\rlf"');
    expect(csvField(undefined)).toBe('');
    expect(csvField(12.5)).toBe('12.5');
  });

  it('keeps text that looks like a formula as text', () => {
    expect(csvField('=1+1', { text: true })).toBe("'=1+1");
    expect(csvField('+5', { text: true })).toBe("'+5");
    expect(csvField('@home', { text: true })).toBe("'@home");
    expect(csvField('-2, really', { text: true })).toBe(`"'-2, really"`);
    expect(csvField(-2)).toBe('-2');
  });

  it('exports log entries oldest first with rounded calories', () => {
    const entries = [
      {
        id: '2',
        date: '2026-12-05',
        sourceType: 'recipe',
        name: 'Chili, "hot"',
        caloriesPerUnit: 980 / 6,
        quantity: 1,
        meal: 'dinner',
        createdAt: AT,
        updatedAt: AT,
      },
      {
        id: '1',
        date: '2026-12-04',
        sourceType: 'quick',
        name: 'Quick add',
        caloriesPerUnit: 300,
        quantity: 0.5,
        createdAt: AT,
        updatedAt: AT,
      },
    ] as LogEntry[];
    const text = logEntriesCsv(entries);
    expect(text.startsWith('﻿')).toBe(true);
    expect(text.slice(1).split('\r\n')).toEqual([
      'date,meal,name,servings,calories_per_serving,calories,type',
      '2026-12-04,,Quick add,0.5,300,150,quick',
      '2026-12-05,dinner,"Chili, ""hot""",1,163.33,163,recipe',
      '',
    ]);
  });

  it('exports weigh-ins with notes', () => {
    const text = weightsCsv([
      weight('b', '2026-12-02', 181.5, { note: 'after run, tired' }),
      weight('a', '2026-12-01', 182, {}),
    ]);
    expect(text.slice(1).split('\r\n')).toEqual([
      'date,weight_lb,note',
      '2026-12-01,182,',
      '2026-12-02,181.5,"after run, tired"',
      '',
    ]);
  });
});

describe('backup reminder timing', () => {
  const today = '2026-12-20';
  const at = (key: string) => new Date(`${key}T12:00:00`).toISOString();

  it('counts local days since the last backup', () => {
    expect(daysSinceBackup(undefined, today)).toBeNull();
    expect(daysSinceBackup(at('2026-12-20'), today)).toBe(0);
    expect(daysSinceBackup(at('2026-12-06'), today)).toBe(14);
    // Late evening local time is still that local day (not the next UTC day).
    expect(daysSinceBackup(new Date('2026-12-19T23:30:00').toISOString(), today)).toBe(1);
    expect(lastBackupText(undefined, today)).toBe('Never');
    expect(lastBackupText(at('2026-12-20'), today)).toBe('Today');
    expect(lastBackupText(at('2026-12-19'), today)).toBe('Yesterday');
    expect(lastBackupText(at('2026-12-01'), today)).toBe('19 days ago');
  });

  it('shows only with data, when never backed up or more than 14 days ago', () => {
    const nudge = (hasData: boolean, lastBackupAt?: string, snoozed?: string) =>
      shouldNudgeBackup({
        hasData,
        today,
        settings: { lastBackupAt, backupNudgeSnoozedUntil: snoozed },
      });
    expect(nudge(false)).toBe(false);
    expect(nudge(true)).toBe(true);
    expect(nudge(true, at('2026-12-06'))).toBe(false); // exactly 14 days
    expect(nudge(true, at('2026-12-05'))).toBe(true); // 15 days
    expect(nudge(false, at('2026-11-01'))).toBe(false);
  });

  it('“Not now” hides it for 7 days', () => {
    expect(snoozeUntil(today)).toBe('2026-12-27');
    const settings = { backupNudgeSnoozedUntil: snoozeUntil(today) };
    expect(shouldNudgeBackup({ hasData: true, settings, today })).toBe(false);
    expect(shouldNudgeBackup({ hasData: true, settings, today: '2026-12-26' })).toBe(false);
    expect(shouldNudgeBackup({ hasData: true, settings, today: '2026-12-27' })).toBe(true);
  });

  it('a backup clears the snooze; settings never store undefined keys', async () => {
    await saveSettings();
    await snoozeBackupNudge('2026-12-27');
    await markBackedUp(AT);
    const stored = await db.settings.get('singleton');
    expect(stored?.lastBackupAt).toBe(AT);
    expect(stored && 'backupNudgeSnoozedUntil' in stored).toBe(false);
  });
});
