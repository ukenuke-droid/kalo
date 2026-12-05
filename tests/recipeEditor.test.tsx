import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import {
  createFood,
  createRecipe,
  getRecipe,
  listEntriesForDate,
  listRecipes,
  logRecipe,
  saveSettings,
  type RecipeInput,
} from '../src/db/repo';

const TODAY = '2026-12-05';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
  await saveSettings({ dailyCalorieGoal: 2000 });
});

async function renderApp(hash: string) {
  window.location.hash = hash;
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main' });
}

const dialog = () => screen.getByRole('dialog');
const toast = () => screen.getByRole('status');
/** "Whole batch 900 cal Per serving 225 cal" */
const totals = () =>
  Array.from(dialog().querySelectorAll('.recipe-totals dt, .recipe-totals dd'))
    .map((el) => el.textContent!.replace(/\s+/g, ' ').trim())
    .join(' ');
const input = (el: HTMLElement, value: string) => fireEvent.input(el, { target: { value } });

/** The header's "+" (the empty state has a "New recipe" button too). */
const newRecipeButton = async () =>
  (await screen.findAllByRole('button', { name: 'New recipe' }))[0];

async function openRecipes() {
  await renderApp('#/foods');
  fireEvent.click(await screen.findByLabelText('Recipes'));
}

const chili: RecipeInput = {
  name: 'Turkey chili',
  servings: 4,
  servingLabel: '1 bowl',
  ingredients: [
    { name: 'Ground turkey', calories: 170, quantity: 4 },
    { name: 'Beans', calories: 110, quantity: 2 },
  ],
};
// Batch 900, 225 per bowl.

describe('Recipe editor', () => {
  it('builds a recipe from a saved food and an ad-hoc ingredient, with live totals', async () => {
    const rice = await createFood({ name: 'Rice', calories: 200, servingLabel: '1 cup' });
    await openRecipes();
    expect(await screen.findByText('No recipes yet')).toBeTruthy();
    fireEvent.click(await newRecipeButton());
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('New recipe');

    input(within(dialog()).getByLabelText('Name'), 'Fried rice');
    input(within(dialog()).getByLabelText('Servings it makes'), '3');
    expect(totals()).toContain('Whole batch 0 cal');

    // From a saved food: search, tap it, set the quantity.
    fireEvent.click(within(dialog()).getByRole('button', { name: /From foods/ }));
    input(within(dialog()).getByRole('searchbox', { name: 'Search foods' }), 'ric');
    fireEvent.click(await within(dialog()).findByRole('button', { name: /^Rice/ }));
    expect(within(dialog()).getByLabelText('Calories per 1 cup')).toHaveProperty('value', '200');
    input(within(dialog()).getByLabelText('Quantity'), '2.5');
    expect(within(dialog()).getByText('500')).toBeTruthy(); // "Adds 500 cal"
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add ingredient' }));
    expect(totals()).toContain('Whole batch 500 cal');
    expect(totals()).toContain('Per serving 167 cal');

    // Ad-hoc: name + calories (+ quantity).
    fireEvent.click(within(dialog()).getByRole('button', { name: /Other/ }));
    input(within(dialog()).getByLabelText('Ingredient'), 'Egg');
    input(within(dialog()).getByLabelText('Calories each'), '70');
    input(within(dialog()).getByLabelText('Quantity'), '2');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add ingredient' }));
    expect(totals()).toContain('Whole batch 640 cal');
    expect(totals()).toContain('Per serving 213 cal');

    // Servings change the per-serving figure live; a bad value shows "—".
    input(within(dialog()).getByLabelText('Servings it makes'), '2');
    expect(totals()).toContain('Per serving 320 cal');
    input(within(dialog()).getByLabelText('Servings it makes'), '0');
    expect(totals()).toContain('Per serving — cal');
    input(within(dialog()).getByLabelText('Servings it makes'), '2');

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const [saved] = await listRecipes();
    expect(saved).toMatchObject({
      name: 'Fried rice',
      servings: 2,
      ingredients: [
        { foodId: rice.id, name: 'Rice', calories: 200, quantity: 2.5 },
        { name: 'Egg', calories: 70, quantity: 2 },
      ],
    });
    expect(
      await screen.findByRole('button', { name: /Fried ricePer serving · makes 2320 cal/ }),
    ).toBeTruthy();
  });

  it('shows friendly inline errors', async () => {
    await openRecipes();
    fireEvent.click(await newRecipeButton());
    input(within(dialog()).getByLabelText('Servings it makes'), '0');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    expect(within(dialog()).getByText('Give the recipe a name.')).toBeTruthy();
    expect(within(dialog()).getByText('Servings need to be more than 0.')).toBeTruthy();

    fireEvent.click(within(dialog()).getByRole('button', { name: /Other/ }));
    input(within(dialog()).getByLabelText('Calories each'), '10001');
    input(within(dialog()).getByLabelText('Quantity'), '0');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add ingredient' }));
    expect(within(dialog()).getByText('Name the ingredient.')).toBeTruthy();
    expect(within(dialog()).getByText('Calories go from 0 to 10,000.')).toBeTruthy();
    expect(within(dialog()).getByText('The amount needs to be more than 0.')).toBeTruthy();
    expect(await listRecipes()).toHaveLength(0);
  });

  it('edits and removes an ingredient', async () => {
    const recipe = await createRecipe(chili);
    await openRecipes();
    fireEvent.click(await screen.findByRole('button', { name: /^Turkey chili/ }));
    expect(totals()).toContain('Per serving (1 bowl) 225 cal');

    fireEvent.click(within(dialog()).getByRole('button', { name: /^Beans/ }));
    input(within(dialog()).getByLabelText('Quantity'), '4');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Done' }));
    expect(totals()).toContain('Whole batch 1,120 cal');

    fireEvent.click(within(dialog()).getByRole('button', { name: /^Ground turkey/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Remove' }));
    expect(totals()).toContain('Whole batch 440 cal');

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(async () =>
      expect((await getRecipe(recipe.id))?.ingredients).toEqual([
        { name: 'Beans', calories: 110, quantity: 4 },
      ]),
    );
  });

  it('logs a serving to today with Undo', async () => {
    const recipe = await createRecipe(chili);
    await openRecipes();
    fireEvent.click(await screen.findByRole('button', { name: /^Turkey chili/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Log a serving' }));
    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(1));
    expect((await listEntriesForDate(TODAY))[0]).toMatchObject({
      sourceType: 'recipe',
      sourceId: recipe.id,
      name: 'Turkey chili',
      caloriesPerUnit: 225,
      quantity: 1,
    });
    await waitFor(() => expect(toast().textContent).toContain('Added Turkey chili'));
    fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(0));
    expect((await getRecipe(recipe.id))?.useCount).toBe(0);
  });

  it('a new recipe is saved by "Log a serving"', async () => {
    await openRecipes();
    fireEvent.click(await newRecipeButton());
    input(within(dialog()).getByLabelText('Name'), 'Smoothie');
    // Nothing to log yet.
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Log a serving' }));
    expect(
      await within(dialog()).findByText('Add an ingredient before logging a serving.'),
    ).toBeTruthy();
    expect(await listRecipes()).toHaveLength(0);
    fireEvent.click(within(dialog()).getByRole('button', { name: /Other/ }));
    input(within(dialog()).getByLabelText('Ingredient'), 'Berries');
    input(within(dialog()).getByLabelText('Calories each'), '80');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add ingredient' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Log a serving' }));
    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(1));
    expect(await listRecipes()).toHaveLength(1);
    expect((await listEntriesForDate(TODAY))[0]).toMatchObject({
      name: 'Smoothie',
      caloriesPerUnit: 80,
    });
  });

  it('editing a recipe in the editor keeps entries already logged', async () => {
    const recipe = await createRecipe(chili);
    await logRecipe(recipe.id, { date: TODAY });
    const before = await listEntriesForDate(TODAY);
    await openRecipes();
    fireEvent.click(await screen.findByRole('button', { name: /^Turkey chili/ }));
    input(within(dialog()).getByLabelText('Name'), 'Turkey chili (big batch)');
    input(within(dialog()).getByLabelText('Servings it makes'), '8');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await getRecipe(recipe.id))?.servings).toBe(8));
    expect(await listEntriesForDate(TODAY)).toEqual(before);
    expect(before[0]).toMatchObject({ name: 'Turkey chili', caloriesPerUnit: 225 });
  });

  it('duplicates, then shows the copy in the editor', async () => {
    await createRecipe(chili);
    await openRecipes();
    fireEvent.click(await screen.findByRole('button', { name: /^Turkey chili/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Duplicate' }));
    await waitFor(() =>
      expect(within(dialog()).getByLabelText('Name')).toHaveProperty(
        'value',
        'Turkey chili (copy)',
      ),
    );
    expect(toast().textContent).toContain('Made a copy: Turkey chili (copy)');
    expect((await listRecipes()).map((r) => r.name)).toEqual([
      'Turkey chili',
      'Turkey chili (copy)',
    ]);
  });

  it('archives with Undo, and restores from the Archived list', async () => {
    const recipe = await createRecipe(chili);
    await openRecipes();
    fireEvent.click(await screen.findByRole('button', { name: /^Turkey chili/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(toast().textContent).toContain('Archived Turkey chili'));
    fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'Archived recipes' })).toBeNull(),
    );

    fireEvent.click(await screen.findByRole('button', { name: /^Turkey chili/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Archive' }));
    const archivedList = await screen.findByRole('list', { name: 'Archived recipes' });
    fireEvent.click(within(archivedList).getByRole('button', { name: /^Turkey chili/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Restore' }));
    await waitFor(async () => expect((await getRecipe(recipe.id))?.archived).toBe(false));
  });

  it('stars and searches recipes', async () => {
    const recipe = await createRecipe(chili);
    await createRecipe({ ...chili, name: 'Apple crumble' });
    await openRecipes();
    fireEvent.click(await screen.findByRole('button', { name: 'Favorite Turkey chili' }));
    await waitFor(async () => expect((await getRecipe(recipe.id))?.favorite).toBe(true));
    input(screen.getByRole('searchbox', { name: 'Search recipes' }), 'crum');
    expect(screen.queryByRole('button', { name: /^Turkey chili/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Apple crumble/ })).toBeTruthy();
    input(screen.getByRole('searchbox', { name: 'Search recipes' }), 'lasagna');
    fireEvent.click(screen.getByRole('button', { name: 'Create recipe “lasagna”' }));
    expect(within(dialog()).getByLabelText('Name')).toHaveProperty('value', 'lasagna');
  });
});

describe('Recipes in the Add sheet', () => {
  it('logs a recipe serving in 2 taps from Today, marked as a recipe', async () => {
    const recipe = await createRecipe({ ...chili, favorite: true });
    await createFood({ name: 'Banana', calories: 105 });
    await renderApp('#/today');

    fireEvent.click(screen.getByRole('button', { name: 'Add' })); // tap 1
    const row = await within(dialog()).findByRole('button', { name: /^Turkey chili/ });
    expect(row.querySelector('.kind-tag')?.textContent).toBe('Recipe');
    expect(
      within(dialog())
        .getByRole('button', { name: /^Banana/ })
        .querySelector('.kind-tag'),
    ).toBeNull();
    fireEvent.click(row); // tap 2

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await listEntriesForDate(TODAY))[0]).toMatchObject({
      sourceType: 'recipe',
      sourceId: recipe.id,
      caloriesPerUnit: 225,
    });
    expect(toast().textContent).toContain('Added Turkey chili');
  });

  it('logs a recipe to the day being viewed, with servings from Adjust', async () => {
    await createRecipe(chili);
    await renderApp('#/today/2026-12-03');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Adjust Turkey chili' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: '0.5 servings' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add' }));
    await waitFor(async () => expect(await listEntriesForDate('2026-12-03')).toHaveLength(1));
    expect((await listEntriesForDate('2026-12-03'))[0]).toMatchObject({
      name: 'Turkey chili',
      quantity: 0.5,
    });
  });
});
