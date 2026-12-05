import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import { DaySummary } from '../src/components/DaySummary';
import { addLogEntry, listEntriesForDate, saveSettings } from '../src/db/repo';

// Fake only the clock (IndexedDB still needs real timers). Today is Sat Dec 5 2026, 12:30.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
});

describe('DaySummary', () => {
  it('shows calories left while under the goal', () => {
    render(<DaySummary eaten={1240} goal={2000} />);
    const ring = screen.getByRole('img');
    expect(ring.getAttribute('aria-label')).toBe('1,240 of 2,000 calories eaten. 760 left.');
    expect(ring.getAttribute('data-tone')).toBe('normal');
    expect(ring.textContent).toBe('760left');
  });

  it('shows "over" calmly when past the goal', () => {
    render(<DaySummary eaten={2250} goal={2000} />);
    const ring = screen.getByRole('img');
    expect(ring.getAttribute('aria-label')).toBe('2,250 of 2,000 calories eaten. Over by 250.');
    expect(ring.getAttribute('data-tone')).toBe('over');
    expect(ring.textContent).toBe('250over');
  });
});

async function renderToday(hash = '#/today') {
  window.location.hash = hash;
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main' });
}

function summaryLabel() {
  return within(screen.getByRole('region', { name: 'Day summary' }))
    .getByRole('img')
    .getAttribute('aria-label');
}

function dialog() {
  return screen.getByRole('dialog');
}

describe('Today', () => {
  beforeEach(async () => {
    await saveSettings({ dailyCalorieGoal: 2000 });
  });

  it('adds a quick entry and updates the totals', async () => {
    await renderToday();
    await waitFor(() => expect(summaryLabel()).toMatch(/^0 of 2,000/));
    expect(screen.getByText('Nothing logged yet today')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Add to Today');
    expect(document.activeElement).toBe(within(dialog()).getByRole('searchbox'));
    const calories = within(dialog()).getByLabelText('Calories');

    fireEvent.input(calories, { target: { value: '350' } });
    fireEvent.input(within(dialog()).getByLabelText('Name (optional)'), {
      target: { value: 'Oatmeal' },
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('button', { name: /Oatmeal/ })).toBeTruthy();
    await waitFor(() => expect(summaryLabel()).toBe('350 of 2,000 calories eaten. 1,650 left.'));
    const [entry] = await listEntriesForDate('2026-12-05');
    expect(entry).toMatchObject({ name: 'Oatmeal', caloriesPerUnit: 350, quantity: 1 });
    expect(entry.meal).toBeUndefined(); // meals are off by default
  });

  it('shows a friendly inline error for bad calories', async () => {
    await renderToday();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add' }));
    expect(within(dialog()).getByText('Enter the calories.')).toBeTruthy();

    const calories = within(dialog()).getByLabelText('Calories');
    fireEvent.input(calories, { target: { value: '20000' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add' }));
    expect(within(dialog()).getByText('Calories go from 0 to 10,000.')).toBeTruthy();
    expect(await listEntriesForDate('2026-12-05')).toHaveLength(0);
  });

  it('edits an entry', async () => {
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 200, name: 'Yogurt' });
    await renderToday();
    fireEvent.click(await screen.findByRole('button', { name: /Yogurt/ }));

    expect(within(dialog()).getByRole('heading').textContent).toBe('Edit entry');
    fireEvent.input(within(dialog()).getByLabelText('Servings'), { target: { value: '1.5' } });
    expect(within(dialog()).getByText('300')).toBeTruthy(); // live total
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(summaryLabel()).toMatch(/^300 of 2,000/));
    expect(screen.getByRole('button', { name: /Yogurt/ }).textContent).toContain('1.5 servings');
  });

  it('deletes an entry and brings it back with Undo', async () => {
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 500, name: 'Pasta' });
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 100, name: 'Apple' });
    await renderToday();
    await waitFor(() => expect(summaryLabel()).toMatch(/^600 of/));

    fireEvent.click(screen.getByRole('button', { name: /Pasta/ }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(summaryLabel()).toMatch(/^100 of/));
    expect(screen.queryByRole('button', { name: /Pasta/ })).toBeNull();
    const toast = screen.getByRole('status');
    expect(toast.textContent).toContain('Deleted Pasta');

    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(summaryLabel()).toMatch(/^600 of/));
    const names = (await listEntriesForDate('2026-12-05')).map((e) => e.name);
    expect(names).toEqual(['Pasta', 'Apple']);
  });

  it('moves between days, with a Today button when away from today', async () => {
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 1800, name: 'Yesterday food' });
    await renderToday();
    expect(screen.queryByRole('button', { name: 'Today' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Yesterday'),
    );
    expect(window.location.hash).toBe('#/today/2026-12-04');
    await waitFor(() => expect(summaryLabel()).toMatch(/^1,800 of/));

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Thu, Dec 3'),
    );
    expect(screen.getByText('2 days ago')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Today'),
    );
    expect(window.location.hash).toBe('#/today');
  });

  it('logs to the day being viewed', async () => {
    await renderToday('#/today/2026-12-01');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Add to Tue, Dec 1',
    );
    fireEvent.input(within(dialog()).getByLabelText('Calories'), { target: { value: '90' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add' }));
    await waitFor(async () => expect(await listEntriesForDate('2026-12-01')).toHaveLength(1));
  });

  it('shows the over-goal state', async () => {
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 2300 });
    await renderToday();
    await waitFor(() => expect(summaryLabel()).toBe('2,300 of 2,000 calories eaten. Over by 300.'));
    expect(screen.getByRole('button', { name: /Quick add/ })).toBeTruthy();
  });

  it('groups by meal when meals are on', async () => {
    await saveSettings({ showMeals: true });
    await addLogEntry({
      date: '2026-12-05',
      caloriesPerUnit: 300,
      name: 'Eggs',
      meal: 'breakfast',
    });
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 150, name: 'Bar', meal: 'snack' });
    await addLogEntry({
      date: '2026-12-05',
      caloriesPerUnit: 200,
      name: 'Toast',
      meal: 'breakfast',
    });
    await renderToday();

    const breakfast = await screen.findByRole('region', { name: 'Breakfast' });
    expect(
      within(breakfast)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Eggs1 serving300 cal', 'Toast1 serving200 cal']);
    expect(breakfast.textContent).toContain('500 cal');
    expect(screen.getByRole('region', { name: 'Snacks' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Lunch' })).toBeNull();

    // The add form preselects the meal for the time of day (12:30 → lunch).
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect((within(dialog()).getByLabelText('Lunch') as HTMLInputElement).checked).toBe(true);
  });
});
