import { describe, expect, it } from 'vitest';
import {
  addLogEntry,
  archiveFood,
  copyEntries,
  createFood,
  deleteLogEntries,
  getFood,
  listEntriesForDate,
  listFoods,
  listLoggables,
  logFood,
  undoLog,
  unarchiveFood,
  updateFood,
} from '../src/db/repo';
import {
  matchesSearch,
  normalizeSearch,
  pickerSections,
  searchLoggables,
  type Loggable,
} from '../src/lib/foodPicker';
import { checkFoodName } from '../src/lib/validation';

const DAY = '2026-12-05';

describe('food CRUD', () => {
  it('creates a food with defaults and trimmed text', async () => {
    const food = await createFood({
      name: '  Greek   yogurt ',
      calories: 120,
      servingLabel: ' 1 cup ',
    });
    expect(food).toMatchObject({
      name: 'Greek yogurt',
      calories: 120,
      servingLabel: '1 cup',
      favorite: false,
      useCount: 0,
      archived: false,
    });
    expect(food.lastUsedAt).toBeUndefined();
    expect(await getFood(food.id)).toEqual(food);
  });

  it('drops a blank serving label', async () => {
    const food = await createFood({ name: 'Apple', calories: 95, servingLabel: '  ' });
    expect('servingLabel' in food).toBe(false);
  });

  it('refuses a food without a name or with bad calories', async () => {
    await expect(createFood({ name: '  ', calories: 100 })).rejects.toThrow(RangeError);
    await expect(createFood({ name: 'Big', calories: 10_001 })).rejects.toThrow(RangeError);
    await expect(createFood({ name: 'Neg', calories: -1 })).rejects.toThrow(RangeError);
    expect(await listFoods()).toHaveLength(0);
  });

  it('updates a food and can clear its serving label', async () => {
    const food = await createFood({ name: 'Toast', calories: 80, servingLabel: '1 slice' });
    const next = await updateFood(food.id, { calories: 90, favorite: true, servingLabel: '' });
    expect(next).toMatchObject({ name: 'Toast', calories: 90, favorite: true });
    expect(next.servingLabel).toBeUndefined();
    expect(next.updatedAt > food.updatedAt).toBe(true);
    await expect(updateFood(food.id, { name: '' })).rejects.toThrow(RangeError);
  });

  it('archives (never deletes) and restores', async () => {
    const a = await createFood({ name: 'Banana', calories: 105 });
    await createFood({ name: 'apple', calories: 95 });
    await archiveFood(a.id);
    expect((await listFoods()).map((f) => f.name)).toEqual(['apple']);
    expect((await listFoods({ archived: true })).map((f) => f.name)).toEqual(['Banana']);
    expect((await listLoggables()).map((f) => f.name)).toEqual(['apple']);
    expect(await getFood(a.id)).toBeTruthy();

    await unarchiveFood(a.id);
    expect((await listFoods()).map((f) => f.name)).toEqual(['apple', 'Banana']);
  });
});

describe('logging a food', () => {
  it('snapshots name and calories and bumps use stats', async () => {
    const food = await createFood({ name: 'Oatmeal', calories: 150 });
    const { entry, previous } = await logFood(food.id, {
      date: DAY,
      quantity: 2,
      meal: 'breakfast',
    });
    expect(entry).toMatchObject({
      date: DAY,
      sourceType: 'food',
      sourceId: food.id,
      name: 'Oatmeal',
      caloriesPerUnit: 150,
      quantity: 2,
      meal: 'breakfast',
    });
    expect(previous).toEqual({ useCount: 0 });
    const after = await getFood(food.id);
    expect(after?.useCount).toBe(1);
    expect(after?.lastUsedAt).toBe(entry.createdAt);
  });

  it('defaults to one serving', async () => {
    const food = await createFood({ name: 'Egg', calories: 70 });
    const { entry } = await logFood(food.id, { date: DAY });
    expect(entry.quantity).toBe(1);
    expect(entry.meal).toBeUndefined();
  });

  it('editing or archiving the food later does not change the logged entry', async () => {
    const food = await createFood({ name: 'Bagel', calories: 280 });
    const { entry } = await logFood(food.id, { date: DAY });
    await updateFood(food.id, { name: 'Everything bagel', calories: 310 });
    await archiveFood(food.id);
    const [logged] = await listEntriesForDate(DAY);
    expect(logged).toEqual(entry);
  });

  it('undo removes the entry and restores the use stats', async () => {
    const food = await createFood({ name: 'Rice', calories: 200 });
    const first = await logFood(food.id, { date: DAY });
    const second = await logFood(food.id, { date: DAY });
    expect((await getFood(food.id))?.useCount).toBe(2);

    await undoLog(second);
    const after = await getFood(food.id);
    expect(after?.useCount).toBe(1);
    expect(after?.lastUsedAt).toBe(first.entry.createdAt);
    expect(await listEntriesForDate(DAY)).toEqual([first.entry]);

    await undoLog(first);
    const reset = await getFood(food.id);
    expect(reset?.useCount).toBe(0);
    expect(reset?.lastUsedAt).toBeUndefined();
    expect(await listEntriesForDate(DAY)).toEqual([]);
  });

  it('undo leaves the stats alone if the food was used again since', async () => {
    const food = await createFood({ name: 'Tea', calories: 5 });
    const first = await logFood(food.id, { date: DAY });
    await logFood(food.id, { date: DAY });
    await undoLog(first);
    expect((await getFood(food.id))?.useCount).toBe(2);
    expect(await listEntriesForDate(DAY)).toHaveLength(1);
  });

  it('refuses an unknown food', async () => {
    await expect(logFood('nope', { date: DAY })).rejects.toThrow();
  });
});

describe('Add sheet ordering', () => {
  const item = (name: string, extra: Partial<Loggable> = {}): Loggable => ({
    kind: 'food',
    id: name,
    name,
    calories: 100,
    favorite: false,
    useCount: 0,
    ...extra,
  });

  it('puts favorites first, then recent by lastUsedAt, then the rest by useCount', () => {
    const items = [
      item('Never used A'),
      item('Popular old', { useCount: 30, lastUsedAt: '2026-11-01T10:00:00.000Z' }),
      item('Fav rarely', { favorite: true, useCount: 1 }),
      item('Fav often', { favorite: true, useCount: 9, lastUsedAt: '2026-12-01T10:00:00.000Z' }),
      item('Yesterday', { useCount: 2, lastUsedAt: '2026-12-04T10:00:00.000Z' }),
      item('Just now', { useCount: 1, lastUsedAt: '2026-12-05T10:00:00.000Z' }),
      item('Never used B'),
    ];
    const sections = pickerSections(items, 2);
    const names = (list: Loggable[]) => list.map((i) => i.name);
    expect(names(sections.favorites)).toEqual(['Fav often', 'Fav rarely']);
    expect(names(sections.recent)).toEqual(['Just now', 'Yesterday']);
    expect(names(sections.rest)).toEqual(['Popular old', 'Never used A', 'Never used B']);
  });

  it('reads the order from the database after logging', async () => {
    const a = await createFood({ name: 'A', calories: 1 });
    const b = await createFood({ name: 'B', calories: 1 });
    const c = await createFood({ name: 'C', calories: 1, favorite: true });
    await logFood(a.id, { date: DAY });
    await logFood(b.id, { date: DAY });
    await logFood(c.id, { date: DAY });
    const sections = pickerSections(await listLoggables());
    expect(sections.favorites.map((i) => i.id)).toEqual([c.id]);
    expect(sections.recent.map((i) => i.id)).toEqual([b.id, a.id]);
    expect(sections.rest).toEqual([]);
  });
});

describe('search', () => {
  const items: Loggable[] = [
    'Greek yogurt',
    'Frozen yogurt',
    'Yogurt parfait',
    'Crème brûlée',
    'Chicken salad',
  ].map((name, i) => ({
    kind: 'food',
    id: String(i),
    name,
    calories: 100,
    favorite: name === 'Frozen yogurt',
    useCount: i,
  }));

  it('normalizes case, accents and spaces', () => {
    expect(normalizeSearch('  Crème   BRÛLÉE ')).toBe('creme brulee');
    expect(matchesSearch('Crème brûlée', 'creme')).toBe(true);
    expect(matchesSearch('Chicken salad', 'salad chick')).toBe(true);
    expect(matchesSearch('Chicken salad', 'tuna')).toBe(false);
  });

  it('ranks prefix matches, then word starts, favorites first within each', () => {
    expect(searchLoggables(items, 'yog').map((i) => i.name)).toEqual([
      'Yogurt parfait',
      'Frozen yogurt',
      'Greek yogurt',
    ]);
    expect(searchLoggables(items, 'ogu').map((i) => i.name)).toEqual([
      'Frozen yogurt',
      'Yogurt parfait',
      'Greek yogurt',
    ]);
    expect(searchLoggables(items, 'pizza')).toEqual([]);
  });

  it('checks food names', () => {
    expect(checkFoodName('  Pho  bo ')).toEqual({ ok: true, value: 'Pho bo' });
    expect(checkFoodName(' ')).toEqual({ ok: false, error: 'Give the food a name.' });
  });
});

describe('copy from another day', () => {
  it('copies all entries to another day with new ids, keeping snapshots and order', async () => {
    const food = await createFood({ name: 'Cereal', calories: 220 });
    await logFood(food.id, { date: '2026-12-04', meal: 'breakfast' });
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 600, name: 'Burrito', meal: 'lunch' });
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 50, name: 'Already here' });
    await updateFood(food.id, { calories: 999 });

    const copies = await copyEntries({ from: '2026-12-04', to: DAY });
    expect(copies).toHaveLength(2);
    const today = await listEntriesForDate(DAY);
    expect(today.map((e) => [e.name, e.caloriesPerUnit, e.meal])).toEqual([
      ['Already here', 50, undefined],
      ['Cereal', 220, 'breakfast'],
      ['Burrito', 600, 'lunch'],
    ]);
    const source = await listEntriesForDate('2026-12-04');
    expect(source).toHaveLength(2);
    expect(new Set([...source, ...today].map((e) => e.id)).size).toBe(5);
    // Copying isn't "using" the food.
    expect((await getFood(food.id))?.useCount).toBe(1);

    await deleteLogEntries(copies.map((e) => e.id));
    expect((await listEntriesForDate(DAY)).map((e) => e.name)).toEqual(['Already here']);
  });

  it('copies one meal only', async () => {
    await addLogEntry({
      date: '2026-12-04',
      caloriesPerUnit: 300,
      name: 'Eggs',
      meal: 'breakfast',
    });
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 700, name: 'Steak', meal: 'dinner' });
    await copyEntries({ from: '2026-12-04', to: DAY, meal: 'dinner' });
    expect((await listEntriesForDate(DAY)).map((e) => e.name)).toEqual(['Steak']);
  });

  it('copies nothing from an empty day', async () => {
    expect(await copyEntries({ from: '2026-11-01', to: DAY })).toEqual([]);
  });
});
