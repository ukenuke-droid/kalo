import { describe, expect, it } from 'vitest';
import {
  archiveRecipe,
  copyName,
  createFood,
  createRecipe,
  duplicateRecipe,
  getRecipe,
  listEntriesForDate,
  listLoggables,
  listRecipes,
  logFood,
  logLoggable,
  logRecipe,
  undoLog,
  unarchiveRecipe,
  updateFood,
  updateRecipe,
  type RecipeInput,
} from '../src/db/repo';
import { dayTotal, ingredientCalories, recipePerServing, recipeTotal } from '../src/lib/calories';
import { pickerSections, searchLoggables } from '../src/lib/foodPicker';
import {
  checkBatchServings,
  checkCalories,
  checkIngredientName,
  checkIngredientQuantity,
  checkRecipeName,
  perServingError,
} from '../src/lib/validation';

const DAY = '2026-12-05';

const chili: RecipeInput = {
  name: 'Turkey chili',
  servings: 6,
  servingLabel: '1 bowl',
  ingredients: [
    { name: 'Ground turkey', calories: 170, quantity: 4 }, // 680
    { name: 'Beans', calories: 110, quantity: 3.5 }, // 385
    { name: 'Tomatoes', calories: 40, quantity: 2 }, // 80
    { name: 'Olive oil', calories: 120, quantity: 0.5 }, // 60
  ],
};
// Batch = 1205; per serving = 200.8333…

describe('recipe math', () => {
  it('totals calories × quantity over all ingredients', () => {
    expect(ingredientCalories({ calories: 110, quantity: 3.5 })).toBe(385);
    expect(recipeTotal(chili.ingredients)).toBe(1205);
    expect(recipeTotal([])).toBe(0);
  });

  it('divides the batch by servings, keeping fractions exact', () => {
    expect(recipePerServing(chili.ingredients, 6)).toBeCloseTo(200.8333, 4);
    expect(recipePerServing(chili.ingredients, 2.5)).toBe(482);
    expect(recipePerServing([{ calories: 100, quantity: 1 }], 3)).toBeCloseTo(33.3333, 4);
    // Fractional quantities and servings together: 0.25 × 400 = 100 over 0.5 servings.
    expect(recipePerServing([{ calories: 400, quantity: 0.25 }], 0.5)).toBe(200);
  });

  it('gives 0 per serving when servings is not a positive number', () => {
    expect(recipePerServing(chili.ingredients, 0)).toBe(0);
    expect(recipePerServing(chili.ingredients, -2)).toBe(0);
    expect(recipePerServing(chili.ingredients, Number.NaN)).toBe(0);
  });

  it('logged servings round like any entry', () => {
    const cpu = recipePerServing(chili.ingredients, 6);
    expect(dayTotal([{ caloriesPerUnit: cpu, quantity: 1 }])).toBe(201);
    expect(dayTotal([{ caloriesPerUnit: cpu, quantity: 1.5 }])).toBe(301);
  });
});

describe('recipe validation', () => {
  it('needs a name, servings > 0 and an ingredient quantity > 0', () => {
    expect(checkRecipeName('  ')).toEqual({ ok: false, error: 'Give the recipe a name.' });
    expect(checkRecipeName(' Chili  verde ')).toEqual({ ok: true, value: 'Chili verde' });
    expect(checkIngredientName('')).toEqual({ ok: false, error: 'Name the ingredient.' });
    expect(checkBatchServings('0')).toEqual({
      ok: false,
      error: 'Servings need to be more than 0.',
    });
    expect(checkBatchServings('2,5')).toEqual({ ok: true, value: 2.5 });
    expect(checkBatchServings('')).toMatchObject({ ok: false });
    expect(checkIngredientQuantity('0')).toEqual({
      ok: false,
      error: 'The amount needs to be more than 0.',
    });
    expect(checkIngredientQuantity('.5')).toEqual({ ok: true, value: 0.5 });
  });

  it('keeps ingredient calories within 0–10,000 and one serving within 10,000', () => {
    expect(checkCalories('10001')).toMatchObject({ ok: false });
    expect(checkCalories('0')).toEqual({ ok: true, value: 0 });
    expect(perServingError(10_000)).toBeNull();
    expect(perServingError(10_000.5)).toMatch(/more servings/);
  });
});

describe('recipe CRUD', () => {
  it('creates a recipe with defaults and cleaned text', async () => {
    const food = await createFood({ name: 'Rice', calories: 200 });
    const recipe = await createRecipe({
      name: '  Fried   rice ',
      servings: 2,
      servingLabel: '  ',
      notes: '  Use day-old rice.  ',
      ingredients: [
        { foodId: food.id, name: ' Rice ', calories: 200, quantity: 2 },
        { name: 'Egg', calories: 70, quantity: 2 },
      ],
    });
    expect(recipe).toMatchObject({
      name: 'Fried rice',
      servings: 2,
      notes: 'Use day-old rice.',
      favorite: false,
      useCount: 0,
      archived: false,
      ingredients: [
        { foodId: food.id, name: 'Rice', calories: 200, quantity: 2 },
        { name: 'Egg', calories: 70, quantity: 2 },
      ],
    });
    expect(recipe).not.toHaveProperty('servingLabel');
    expect(recipe.ingredients[1]).not.toHaveProperty('foodId');
    expect(await getRecipe(recipe.id)).toEqual(recipe);
  });

  it('refuses bad recipes', async () => {
    await expect(createRecipe({ ...chili, name: ' ' })).rejects.toThrow(RangeError);
    await expect(createRecipe({ ...chili, servings: 0 })).rejects.toThrow(RangeError);
    await expect(
      createRecipe({ ...chili, ingredients: [{ name: 'X', calories: 10, quantity: 0 }] }),
    ).rejects.toThrow(RangeError);
    await expect(
      createRecipe({ ...chili, ingredients: [{ name: 'X', calories: 10_001, quantity: 1 }] }),
    ).rejects.toThrow(RangeError);
    await expect(
      createRecipe({ ...chili, ingredients: [{ name: ' ', calories: 10, quantity: 1 }] }),
    ).rejects.toThrow(RangeError);
    // A big batch is fine as long as one serving stays within 10,000.
    await expect(
      createRecipe({
        name: 'Party tray',
        servings: 1,
        ingredients: [{ name: 'Wings', calories: 9000, quantity: 2 }],
      }),
    ).rejects.toThrow(RangeError);
    await expect(
      createRecipe({
        name: 'Party tray',
        servings: 4,
        ingredients: [{ name: 'Wings', calories: 9000, quantity: 2 }],
      }),
    ).resolves.toMatchObject({ name: 'Party tray' });
    expect(await listRecipes()).toHaveLength(1);
  });

  it('updates fields and keeps the rest', async () => {
    const recipe = await createRecipe(chili);
    const next = await updateRecipe(recipe.id, { servings: 8, notes: 'Spicy' });
    expect(next).toMatchObject({ name: 'Turkey chili', servings: 8, notes: 'Spicy' });
    expect(next.ingredients).toHaveLength(4);
    const cleared = await updateRecipe(recipe.id, { notes: '', servingLabel: '' });
    expect(cleared).not.toHaveProperty('notes');
    expect(cleared).not.toHaveProperty('servingLabel');
    await expect(updateRecipe(recipe.id, { servings: -1 })).rejects.toThrow(RangeError);
    expect((await getRecipe(recipe.id))?.servings).toBe(8);
  });

  it('archives and restores (soft delete only)', async () => {
    const a = await createRecipe(chili);
    const b = await createRecipe({ ...chili, name: 'Apple crumble' });
    await archiveRecipe(a.id);
    expect((await listRecipes()).map((r) => r.name)).toEqual(['Apple crumble']);
    expect((await listRecipes({ archived: true })).map((r) => r.name)).toEqual(['Turkey chili']);
    expect((await listLoggables()).map((i) => i.id)).toEqual([b.id]);
    await unarchiveRecipe(a.id);
    expect((await listRecipes()).map((r) => r.name)).toEqual(['Apple crumble', 'Turkey chili']);
  });

  it('duplicates for a variation, starting fresh', async () => {
    const recipe = await createRecipe({ ...chili, favorite: true, notes: 'Mild' });
    await logRecipe(recipe.id, { date: DAY });
    const copy = await duplicateRecipe(recipe.id);
    expect(copy.id).not.toBe(recipe.id);
    expect(copy).toMatchObject({
      name: 'Turkey chili (copy)',
      servings: 6,
      servingLabel: '1 bowl',
      notes: 'Mild',
      favorite: false,
      useCount: 0,
      archived: false,
      ingredients: chili.ingredients,
    });
    expect(copy).not.toHaveProperty('lastUsedAt');

    // Editing the copy leaves the original alone (no shared ingredient objects).
    await updateRecipe(copy.id, { ingredients: [{ name: 'Lentils', calories: 230, quantity: 4 }] });
    expect((await getRecipe(recipe.id))?.ingredients).toEqual(chili.ingredients);

    expect((await duplicateRecipe(recipe.id)).name).toBe('Turkey chili (copy 2)');
    expect((await duplicateRecipe(copy.id)).name).toBe('Turkey chili (copy 3)');
  });

  it('names copies without stacking suffixes', () => {
    const taken = new Set(['soup', 'soup (copy)']);
    expect(copyName('Soup', new Set())).toBe('Soup (copy)');
    expect(copyName('Soup', taken)).toBe('Soup (copy 2)');
    expect(copyName('Soup (copy)', taken)).toBe('Soup (copy 2)');
    expect(copyName('x'.repeat(120), new Set())).toHaveLength(120);
  });
});

describe('logging a recipe', () => {
  it('snapshots name + per-serving calories into a recipe entry and bumps use stats', async () => {
    const recipe = await createRecipe(chili);
    const result = await logRecipe(recipe.id, { date: DAY, quantity: 1.5, meal: 'dinner' });
    expect(result.entry).toMatchObject({
      date: DAY,
      sourceType: 'recipe',
      sourceId: recipe.id,
      name: 'Turkey chili',
      quantity: 1.5,
      meal: 'dinner',
    });
    expect(result.entry.caloriesPerUnit).toBeCloseTo(1205 / 6, 10);
    expect(result.previous).toEqual({ useCount: 0 });
    const used = await getRecipe(recipe.id);
    expect(used?.useCount).toBe(1);
    expect(used?.lastUsedAt).toBe(result.entry.createdAt);
  });

  it('Undo removes the entry and puts the use stats back', async () => {
    const recipe = await createRecipe(chili);
    const first = await logRecipe(recipe.id, { date: DAY });
    const second = await logRecipe(recipe.id, { date: DAY });
    await undoLog(second);
    expect(await listEntriesForDate(DAY)).toEqual([first.entry]);
    expect(await getRecipe(recipe.id)).toMatchObject({
      useCount: 1,
      lastUsedAt: first.entry.createdAt,
    });
    await undoLog(first);
    const back = await getRecipe(recipe.id);
    expect(back?.useCount).toBe(0);
    expect(back).not.toHaveProperty('lastUsedAt');
  });

  it('refuses a missing recipe', async () => {
    await expect(logRecipe('nope', { date: DAY })).rejects.toThrow();
    expect(await listEntriesForDate(DAY)).toHaveLength(0);
  });
});

describe('snapshot rule (the M3 done criterion)', () => {
  it('editing a recipe does not change previously logged entries', async () => {
    const recipe = await createRecipe(chili);
    const { entry } = await logRecipe(recipe.id, { date: DAY });
    const before = await listEntriesForDate(DAY);

    await updateRecipe(recipe.id, {
      name: 'Turkey chili v2',
      servings: 4,
      ingredients: [...chili.ingredients, { name: 'Cheese', calories: 110, quantity: 2 }],
    });

    expect(await listEntriesForDate(DAY)).toEqual(before);
    expect(before[0]).toMatchObject({ id: entry.id, name: 'Turkey chili' });
    expect(before[0].caloriesPerUnit).toBeCloseTo(1205 / 6, 10);

    // New logs use the new version.
    const next = await logRecipe(recipe.id, { date: DAY });
    expect(next.entry.name).toBe('Turkey chili v2');
    expect(next.entry.caloriesPerUnit).toBe((1205 + 220) / 4);
  });

  it('archiving or duplicating a recipe does not change logged entries', async () => {
    const recipe = await createRecipe(chili);
    await logRecipe(recipe.id, { date: DAY });
    const before = await listEntriesForDate(DAY);
    const copy = await duplicateRecipe(recipe.id);
    await updateRecipe(copy.id, { servings: 1 });
    await archiveRecipe(recipe.id);
    expect(await listEntriesForDate(DAY)).toEqual(before);
  });

  it('editing a saved food does not change recipes that use it', async () => {
    const beans = await createFood({ name: 'Beans', calories: 110 });
    const recipe = await createRecipe({
      name: 'Bean bowl',
      servings: 1,
      ingredients: [{ foodId: beans.id, name: beans.name, calories: beans.calories, quantity: 2 }],
    });
    await updateFood(beans.id, { name: 'Black beans', calories: 130 });
    expect((await getRecipe(recipe.id))?.ingredients[0]).toEqual({
      foodId: beans.id,
      name: 'Beans',
      calories: 110,
      quantity: 2,
    });
  });
});

describe('recipes in the Add sheet', () => {
  it('lists foods and recipes together, recipes as per-serving items', async () => {
    const food = await createFood({ name: 'Banana', calories: 105 });
    const recipe = await createRecipe(chili);
    const items = await listLoggables();
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.id === food.id)).toMatchObject({ kind: 'food', calories: 105 });
    const r = items.find((i) => i.id === recipe.id)!;
    expect(r).toMatchObject({ kind: 'recipe', name: 'Turkey chili', servingLabel: '1 bowl' });
    expect(r.calories).toBeCloseTo(1205 / 6, 10);
  });

  it('logLoggable logs a recipe item as a recipe entry', async () => {
    const recipe = await createRecipe(chili);
    const item = (await listLoggables())[0];
    const { entry } = await logLoggable(item, { date: DAY });
    expect(entry).toMatchObject({ sourceType: 'recipe', sourceId: recipe.id });
  });

  it('orders favorites, recent and the rest across foods and recipes', async () => {
    const soup = await createRecipe({ ...chili, name: 'Soup', favorite: true });
    const toast = await createFood({ name: 'Toast', calories: 80 });
    const chiliR = await createRecipe(chili);
    await createRecipe({ ...chili, name: 'Never made' });
    await createFood({ name: 'Never eaten', calories: 1 });
    await logFood(toast.id, { date: '2026-12-03' });
    await logRecipe(chiliR.id, { date: '2026-12-04' });
    await logRecipe(soup.id, { date: '2026-12-04' });

    const { favorites, recent, rest } = pickerSections(await listLoggables());
    expect(favorites.map((i) => i.name)).toEqual(['Soup']);
    expect(recent.map((i) => i.name)).toEqual(['Turkey chili', 'Toast']);
    expect(rest.map((i) => i.name)).toEqual(['Never eaten', 'Never made']);
  });

  it('search finds recipes and foods alike', async () => {
    await createRecipe(chili);
    await createFood({ name: 'Chili flakes', calories: 5 });
    await createFood({ name: 'Turkey slices', calories: 60 });
    const items = await listLoggables();
    expect(searchLoggables(items, 'chili').map((i) => i.name)).toEqual([
      'Chili flakes',
      'Turkey chili',
    ]);
    expect(searchLoggables(items, 'turk').map((i) => i.name)).toEqual([
      'Turkey chili',
      'Turkey slices',
    ]);
  });
});
