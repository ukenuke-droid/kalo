import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import {
  addLogEntry,
  createFood,
  getFood,
  listEntriesForDate,
  listFoods,
  logFood,
  saveSettings,
} from '../src/db/repo';

const TODAY = '2026-12-05';

// Fake only the clock (IndexedDB still needs real timers). Today is Sat Dec 5 2026, 12:30.
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
  await saveSettings({ dailyCalorieGoal: 2000 });
});

async function renderApp(hash = '#/today') {
  window.location.hash = hash;
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main' });
}

const dialog = () => screen.getByRole('dialog');
const toast = () => screen.getByRole('status');

async function openAdd() {
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  return dialog();
}

function sectionNames(sheet: HTMLElement, title: string): string[] {
  const section = within(sheet).getByRole('region', { name: title });
  return within(section)
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.entry-name')!.textContent!);
}

describe('Add sheet', () => {
  it('logs a usual food in 2 taps from Today, then Undo takes it back', async () => {
    const food = await createFood({ name: 'Greek yogurt', calories: 120, servingLabel: '1 cup' });
    await renderApp();

    // Tap 1: + Add. Tap 2: the food.
    await openAdd();
    fireEvent.click(await within(dialog()).findByRole('button', { name: /^Greek yogurt/ }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const [entry] = await listEntriesForDate(TODAY);
    expect(entry).toMatchObject({
      name: 'Greek yogurt',
      caloriesPerUnit: 120,
      quantity: 1,
      sourceType: 'food',
      sourceId: food.id,
    });
    expect(
      await screen.findByRole('button', { name: /Greek yogurt1 serving120 cal/ }),
    ).toBeTruthy();
    expect(toast().textContent).toContain('Added Greek yogurt');
    expect((await getFood(food.id))?.useCount).toBe(1);

    fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(0));
    expect((await getFood(food.id))?.useCount).toBe(0);
    await waitFor(() => expect(screen.getByText('Nothing logged yet today')).toBeTruthy());
  });

  it('opens the logged entry from the toast’s Adjust', async () => {
    await createFood({ name: 'Banana', calories: 105 });
    await renderApp();
    await openAdd();
    fireEvent.click(await within(dialog()).findByRole('button', { name: /^Banana/ }));
    await waitFor(() => expect(toast().textContent).toContain('Added Banana'));

    fireEvent.click(within(toast()).getByRole('button', { name: 'Adjust' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Edit entry');
    fireEvent.input(within(dialog()).getByLabelText('Servings'), { target: { value: '2' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await listEntriesForDate(TODAY))[0].quantity).toBe(2));
  });

  it('⋯ picks servings before logging', async () => {
    await createFood({ name: 'Rice', calories: 200, servingLabel: '1 cup' });
    await renderApp();
    await openAdd();
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Adjust Rice' }));

    expect(within(dialog()).getByRole('heading', { level: 3 }).textContent).toBe('Rice');
    expect(within(dialog()).getByText('1 cup · 200 cal per serving')).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: '1.5 servings' }));
    expect(within(dialog()).getByText('300')).toBeTruthy(); // live total
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add' }));

    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(1));
    expect((await listEntriesForDate(TODAY))[0]).toMatchObject({ name: 'Rice', quantity: 1.5 });
  });

  it('long-press opens Adjust too', async () => {
    await createFood({ name: 'Toast', calories: 80 });
    await renderApp();
    await openAdd();
    const row = await within(dialog()).findByRole('button', { name: /^Toast/ });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
    fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 });
    vi.advanceTimersByTime(600);
    fireEvent.pointerUp(row);
    fireEvent.click(row); // the click after a long press is swallowed
    vi.useFakeTimers({ toFake: ['Date'] });
    expect(await within(dialog()).findByRole('heading', { level: 3 })).toBeTruthy();
    expect(await listEntriesForDate(TODAY)).toHaveLength(0);
  });

  it('lists favorites, then recent, then the rest by use', async () => {
    const often = await createFood({ name: 'Often', calories: 1 });
    await createFood({ name: 'Never', calories: 1 });
    const fav = await createFood({ name: 'Fav', calories: 1, favorite: true });
    const recent = await createFood({ name: 'Recent', calories: 1 });
    for (let i = 0; i < 3; i++) await logFood(often.id, { date: '2026-11-01' });
    await logFood(fav.id, { date: '2026-12-01' });
    await logFood(recent.id, { date: '2026-12-04' });
    await renderApp();
    const sheet = await openAdd();

    await within(sheet).findByRole('region', { name: 'Favorites' });
    expect(sectionNames(sheet, 'Favorites')).toEqual(['Fav']);
    expect(sectionNames(sheet, 'Recent')).toEqual(['Recent', 'Often']);
    expect(sectionNames(sheet, 'More foods')).toEqual(['Never']);
  });

  it('searches, and offers to create a food when nothing matches', async () => {
    await createFood({ name: 'Greek yogurt', calories: 120 });
    await createFood({ name: 'Granola', calories: 200 });
    await renderApp();
    const sheet = await openAdd();
    const search = within(sheet).getByRole('searchbox', { name: 'Search foods' });

    fireEvent.input(search, { target: { value: 'gre' } });
    await waitFor(() => expect(sectionNames(sheet, 'Results')).toEqual(['Greek yogurt']));

    fireEvent.input(search, { target: { value: 'Pizza slice' } });
    expect(within(sheet).getByText('No saved foods match “Pizza slice”')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create food “Pizza slice”' }));

    expect((within(sheet).getByLabelText('Name') as HTMLInputElement).value).toBe('Pizza slice');
    const calories = within(sheet).getByLabelText('Calories');
    expect(document.activeElement).toBe(calories);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save and add' }));
    expect(within(sheet).getByText('Enter the calories.')).toBeTruthy();

    fireEvent.input(calories, { target: { value: '285' } });
    fireEvent.input(within(sheet).getByLabelText('Serving (optional)'), {
      target: { value: '1 slice' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save and add' }));

    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(1));
    const food = (await listFoods()).find((f) => f.name === 'Pizza slice');
    expect(food).toMatchObject({ calories: 285, servingLabel: '1 slice', useCount: 1 });
    expect((await listEntriesForDate(TODAY))[0]).toMatchObject({
      name: 'Pizza slice',
      sourceId: food!.id,
    });
    await waitFor(() => expect(toast().textContent).toContain('Added Pizza slice'));
  });

  it('quick entry can save the food for next time', async () => {
    await renderApp();
    const sheet = await openAdd();
    fireEvent.input(within(sheet).getByLabelText('Calories'), { target: { value: '450' } });
    fireEvent.click(within(sheet).getByLabelText('Save as food'));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
    expect(within(sheet).getByText('Name the food to save it.')).toBeTruthy();

    fireEvent.input(within(sheet).getByLabelText('Name'), { target: { value: 'Burrito bowl' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));

    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(1));
    const [food] = await listFoods();
    expect(food).toMatchObject({ name: 'Burrito bowl', calories: 450, useCount: 1 });
    expect((await listEntriesForDate(TODAY))[0]).toMatchObject({
      sourceType: 'food',
      sourceId: food.id,
    });

    await waitFor(() => expect(toast().textContent).toContain('Saved and added Burrito bowl'));
    // Next time it's one tap away.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const next = await openAdd();
    expect(await within(next).findByRole('region', { name: 'Recent' })).toBeTruthy();
  });

  it('copies yesterday’s entries to the day being viewed, with Undo', async () => {
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 300, name: 'Eggs' });
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 650, name: 'Pasta' });
    await renderApp();
    const sheet = await openAdd();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Copy from another day' }));

    expect((within(sheet).getByLabelText('Copy from') as HTMLInputElement).value).toBe(
      '2026-12-04',
    );
    const copy = await within(sheet).findByRole('button', { name: 'Copy 2 entries · 950 cal' });
    fireEvent.click(copy);

    await waitFor(async () =>
      expect((await listEntriesForDate(TODAY)).map((e) => e.name)).toEqual(['Eggs', 'Pasta']),
    );
    await waitFor(() => expect(toast().textContent).toContain('Copied 2 entries to Today'));
    fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await listEntriesForDate(TODAY)).toHaveLength(0));
    expect(await listEntriesForDate('2026-12-04')).toHaveLength(2);
  });

  it('copies one meal when meals are on', async () => {
    await saveSettings({ showMeals: true });
    await addLogEntry({
      date: '2026-12-04',
      caloriesPerUnit: 300,
      name: 'Eggs',
      meal: 'breakfast',
    });
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 650, name: 'Pasta', meal: 'dinner' });
    await renderApp();
    const sheet = await openAdd();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Copy from another day' }));
    fireEvent.click(await within(sheet).findByLabelText('Dinner'));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Copy 1 entry · 650 cal' }));
    await waitFor(async () =>
      expect((await listEntriesForDate(TODAY)).map((e) => [e.name, e.meal])).toEqual([
        ['Pasta', 'dinner'],
      ]),
    );
  });
});

describe('Foods tab', () => {
  it('creates, favorites, searches and archives foods (with Undo and Restore)', async () => {
    await renderApp('#/foods');
    expect(await screen.findByText('No saved foods yet')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'New food' })[0]);
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('New food');
    fireEvent.input(within(dialog()).getByLabelText('Name'), { target: { value: 'Oat milk' } });
    fireEvent.input(within(dialog()).getByLabelText('Calories'), { target: { value: '90' } });
    fireEvent.input(within(dialog()).getByLabelText('Serving (optional)'), {
      target: { value: '1 cup' },
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save food' }));
    await screen.findByRole('button', { name: /^Oat milk1 cup90 cal/ });
    await createFood({ name: 'Apple', calories: 95 });

    // Favorite star
    const star = await screen.findByRole('button', { name: 'Favorite Oat milk' });
    expect(star.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(star);
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Favorite Oat milk' }).getAttribute('aria-pressed'),
      ).toBe('true'),
    );

    // Search
    fireEvent.input(screen.getByRole('searchbox', { name: 'Search foods' }), {
      target: { value: 'app' },
    });
    expect(screen.queryByRole('button', { name: /^Oat milk/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Apple/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    // Edit → Archive → Undo
    fireEvent.click(screen.getByRole('button', { name: /^Oat milk/ }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Edit food');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(toast().textContent).toContain('Archived Oat milk'));
    expect((await listFoods({ archived: true })).map((f) => f.name)).toEqual(['Oat milk']);
    fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByText(/^Archived \(/)).toBeNull());

    // Archive again, then restore from the Archived list.
    fireEvent.click(await screen.findByRole('button', { name: /^Oat milk/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Archive' }));
    fireEvent.click(await screen.findByText('Archived (1)'));
    fireEvent.click(screen.getByRole('button', { name: /^Oat milk/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Restore' }));
    await waitFor(async () => expect(await listFoods({ archived: true })).toHaveLength(0));
    expect((await listFoods()).map((f) => f.name)).toEqual(['Apple', 'Oat milk']);
  });

  it('editing a food keeps entries already logged', async () => {
    const food = await createFood({ name: 'Bagel', calories: 280 });
    await logFood(food.id, { date: TODAY });
    await renderApp('#/foods');
    fireEvent.click(await screen.findByRole('button', { name: /^Bagel/ }));
    fireEvent.input(within(dialog()).getByLabelText('Calories'), { target: { value: '320' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await getFood(food.id))?.calories).toBe(320));
    expect((await listEntriesForDate(TODAY))[0].caloriesPerUnit).toBe(280);
  });

  it('shows the Recipes placeholder', async () => {
    await renderApp('#/foods');
    fireEvent.click(await screen.findByLabelText('Recipes'));
    expect(screen.getByText('Recipes are on the way')).toBeTruthy();
  });
});
