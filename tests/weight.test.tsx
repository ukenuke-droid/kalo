import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import { WeightChart } from '../src/components/WeightChart';
import type { WeightEntry } from '../src/db/model';
import { getSettings, listWeights, saveSettings, upsertWeight } from '../src/db/repo';
import { movingAverage } from '../src/lib/trend';

// Fake only the clock (IndexedDB still needs real timers). Today is Sat Dec 5 2026, 12:30.
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
  await saveSettings();
});

async function renderWeight() {
  window.location.hash = '#/weight';
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main' });
}

function weightField() {
  return within(screen.getByRole('form', { name: 'Weigh-in' })).getByLabelText(
    'Weight',
  ) as HTMLInputElement;
}

function saveButton() {
  return within(screen.getByRole('form', { name: 'Weigh-in' })).getByRole('button', {
    name: 'Save',
  });
}

function toast() {
  return document.querySelector<HTMLElement>('.toast-region')!;
}

describe('Weight tab', () => {
  it('shows the empty state and saves a first weigh-in', async () => {
    await renderWeight();
    expect(await screen.findByText('No weigh-ins yet')).toBeTruthy();
    expect(weightField().value).toBe('');

    fireEvent.click(saveButton());
    expect(await screen.findByText('Enter your weight.')).toBeTruthy();
    fireEvent.input(weightField(), { target: { value: '800' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText('Weight goes from 50 to 700 lb.')).toBeTruthy();

    fireEvent.input(weightField(), { target: { value: '182.4' } });
    fireEvent.click(saveButton());
    await waitFor(async () => expect(await listWeights()).toHaveLength(1));
    expect((await listWeights())[0]).toMatchObject({ date: '2026-12-05', weightLb: 182.4 });

    // One weigh-in: a "Latest" stat, no trend yet, and a nudge to set a goal.
    expect(
      await screen.findByText('Your trend line starts with your second weigh-in.'),
    ).toBeTruthy();
    expect(screen.getByText('Latest')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Set a goal weight/ }).getAttribute('href')).toBe(
      '#/settings',
    );
    expect(screen.queryByText('No weigh-ins yet')).toBeNull();
  });

  it('prefills with the last weight and overwrites the same date (with Undo)', async () => {
    await upsertWeight({ date: '2026-12-03', weightLb: 184.2 });
    await renderWeight();
    await waitFor(() => expect(weightField().value).toBe('184.2'));
    expect(screen.getByText('Last weigh-in: 184.2 lb, Thu, Dec 3.')).toBeTruthy();

    // Saving the prefill as-is logs today.
    fireEvent.click(saveButton());
    await waitFor(async () => expect(await listWeights()).toHaveLength(2));
    expect(await screen.findByText('Today is saved as 184.2 lb. Saving replaces it.')).toBeTruthy();

    // Same date again: overwrite, still two entries.
    fireEvent.input(weightField(), { target: { value: '183.0' } });
    fireEvent.click(saveButton());
    await waitFor(async () =>
      expect((await listWeights()).map((e) => e.weightLb)).toEqual([184.2, 183]),
    );
    expect(await screen.findByText('Saved 183.0 lb for Today')).toBeTruthy();

    // Undo puts the overwritten value back.
    fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' }));
    await waitFor(async () =>
      expect((await listWeights()).map((e) => e.weightLb)).toEqual([184.2, 184.2]),
    );
  });

  it('logs a past day from the date picker, with a note', async () => {
    await renderWeight();
    const picker = await screen.findByLabelText(/^Date:/);
    fireEvent.change(picker, { target: { value: '2026-12-01' } });
    expect(
      within(screen.getByRole('form', { name: 'Weigh-in' })).getByText('Tue, Dec 1'),
    ).toBeTruthy();
    fireEvent.input(weightField(), { target: { value: '185' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add a note' }));
    fireEvent.input(screen.getByLabelText('Note (optional)'), { target: { value: 'Holiday' } });
    fireEvent.click(saveButton());
    await waitFor(async () =>
      expect(await listWeights()).toMatchObject([
        { date: '2026-12-01', weightLb: 185, note: 'Holiday' },
      ]),
    );
    // The form goes back to today.
    expect(await screen.findByLabelText(/^Date: Sat, Dec 5/)).toBeTruthy();
  });

  it('shows stats, the range change and distance to goal', async () => {
    await saveSettings({ goalWeightLb: 175 });
    await upsertWeight({ date: '2026-10-01', weightLb: 190 });
    await upsertWeight({ date: '2026-12-04', weightLb: 184 });
    await upsertWeight({ date: '2026-12-05', weightLb: 182 });
    await renderWeight();
    const stats = await screen.findByRole('region', { name: 'Weight stats' });
    await waitFor(() => expect(stats.textContent).toContain('Trend183.0 lb7-day average'));
    expect(stats.textContent).toContain('Change · 3M↓ −7.0 lbSince Oct 1');
    expect(stats.textContent).toContain('To goal8.0 lbGoal 175.0 lb');

    // 1M: Oct 1 drops out of the range.
    fireEvent.click(screen.getByLabelText('1M'));
    await waitFor(() => expect(stats.textContent).toContain('Change · 1M↓ −1.0 lbSince Dec 4'));
    expect(screen.getByRole('img', { name: /2 weigh-ins in the last month/ })).toBeTruthy();
  });

  it('edits a weigh-in, then deletes it with Undo', async () => {
    await upsertWeight({ date: '2026-12-04', weightLb: 184 });
    await upsertWeight({ date: '2026-12-05', weightLb: 182 });
    await renderWeight();

    fireEvent.click(await screen.findByRole('button', { name: /Yesterday/ }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText('Friday, December 4, 2026')).toBeTruthy();
    const field = within(sheet).getByLabelText('Weight');
    fireEvent.input(field, { target: { value: '30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await within(sheet).findByText('Weight goes from 50 to 700 lb.')).toBeTruthy();
    fireEvent.input(field, { target: { value: '183.5' } });
    fireEvent.input(within(sheet).getByLabelText('Note (optional)'), {
      target: { value: 'late dinner' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(async () =>
      expect((await listWeights())[0]).toMatchObject({ weightLb: 183.5, note: 'late dinner' }),
    );
    expect(await screen.findByText('late dinner')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Yesterday/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await listWeights()).toHaveLength(1));
    expect(await screen.findByText('Deleted 183.5 lb · Yesterday')).toBeTruthy();
    fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await listWeights()).toHaveLength(2));
    expect(await screen.findByText('late dinner')).toBeTruthy();
  });
});

describe('Settings goal weight', () => {
  it('saves, shows and clears the optional goal weight', async () => {
    window.location.hash = '#/settings';
    render(<App />);
    const field = (await screen.findByLabelText('Goal weight (optional)')) as HTMLInputElement;
    expect(field.value).toBe('');
    fireEvent.input(field, { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Weight goes from 50 to 700 lb.')).toBeTruthy();

    fireEvent.input(field, { target: { value: '172.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect((await getSettings()).goalWeightLb).toBe(172.5);

    fireEvent.input(field, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await getSettings()).goalWeightLb).toBeUndefined());
  });
});

describe('WeightChart', () => {
  const entry = (date: string, weightLb: number): WeightEntry => ({
    id: date,
    date,
    weightLb,
    createdAt: '',
  });
  const entries = [
    entry('2026-11-28', 186),
    entry('2026-11-30', 185),
    entry('2026-12-02', 184.6),
    entry('2026-12-05', 183.8),
  ];

  it('draws daily dots, the trend line and a nearby goal', () => {
    const { container } = render(
      <WeightChart
        entries={entries}
        trend={movingAverage(entries)}
        from="2026-11-05"
        to="2026-12-05"
        goalLb={182}
        rangePhrase="the last month"
        showTrend
      />,
    );
    expect(container.querySelectorAll('.chart-dot')).toHaveLength(4);
    expect(container.querySelector('.chart-trend')?.getAttribute('d')).toMatch(/^M.* L.* L.* L/);
    expect(container.querySelector('.chart-goal')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Weight chart: 4 weigh-ins in the last month. Trend from 186.0 to 184.5 lb.',
    );
  });

  it('notes a goal far outside the view and shows an empty range calmly', () => {
    const { container, rerender } = render(
      <WeightChart
        entries={entries}
        trend={movingAverage(entries)}
        from="2026-11-05"
        to="2026-12-05"
        goalLb={150}
        rangePhrase="the last month"
        showTrend
      />,
    );
    expect(container.querySelector('.chart-goal')).toBeNull();
    expect(screen.getByText('Goal (150.0 lb) is outside this view.')).toBeTruthy();

    rerender(
      <WeightChart
        entries={entries}
        trend={movingAverage(entries)}
        from="2026-12-10"
        to="2026-12-20"
        rangePhrase="the last month"
        showTrend
      />,
    );
    expect(screen.getByText('No weigh-ins in the last month.')).toBeTruthy();
  });
});
