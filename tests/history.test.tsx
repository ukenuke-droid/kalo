import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import { addLogEntry, saveSettings } from '../src/db/repo';

// Fake only the clock (IndexedDB still needs real timers). Today is Sat Dec 5 2026, 12:30.
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
  await saveSettings({ dailyCalorieGoal: 2000 });
});

async function renderAt(hash: string) {
  window.location.hash = hash;
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main' });
}

const log = (date: string, caloriesPerUnit: number, name = 'Meal') =>
  addLogEntry({ date, caloriesPerUnit, name });

function calendar() {
  return screen.getByRole('region', { name: /^Calendar/ });
}

function title() {
  return screen.getByRole('heading', { level: 1 }).textContent;
}

describe('History', () => {
  it('opens from the Today heading on the viewed month, marking each day', async () => {
    await log('2026-11-20', 1500);
    await log('2026-11-21', 1800);
    await log('2026-11-21', 600); // 2,400: over
    await renderAt('#/today/2026-11-21');

    const link = screen.getByRole('link', { name: 'Open calendar, November 2026' });
    expect(link.getAttribute('href')).toBe('#/history/2026-11/2026-11-21');
    fireEvent.click(link);
    window.location.hash = '#/history/2026-11/2026-11-21'; // jsdom doesn't follow hash links
    await waitFor(() => expect(title()).toBe('November 2026'));

    const under = await within(calendar()).findByRole('button', {
      name: 'Friday, November 20, 2026, 1,500 calories, within goal',
    });
    expect(under.getAttribute('data-status')).toBe('under');
    const over = within(calendar()).getByRole('button', {
      name: 'Saturday, November 21, 2026, 2,400 calories, over goal',
    });
    expect(over.getAttribute('data-status')).toBe('over');
    expect(over.className).toContain('cal-day--selected');
    const empty = within(calendar()).getByRole('button', {
      name: 'Sunday, November 22, 2026, nothing logged',
    });
    expect(empty.getAttribute('data-status')).toBe('none');
    // The tab bar keeps Today active.
    expect(screen.getByRole('link', { name: 'Today' }).getAttribute('aria-current')).toBe('page');
  });

  it('marks today and leaves future days inert', async () => {
    await renderAt('#/history/2026-12');
    const todayCell = await within(calendar()).findByRole('button', {
      name: 'Today, Saturday, December 5, 2026, nothing logged',
    });
    expect(todayCell.getAttribute('aria-current')).toBe('date');
    expect(within(calendar()).queryByRole('button', { name: /December 6, 2026/ })).toBeNull();
    const buttons = within(calendar()).getAllByRole('button');
    // Nov 29 – Dec 5 are past/today; Dec 6 onwards (and Jan 1–2) are not buttons.
    expect(buttons).toHaveLength(7);
    expect((screen.getByRole('button', { name: 'Next month' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('never shows a future month', async () => {
    await renderAt('#/history/2027-02');
    await waitFor(() => expect(title()).toBe('December 2026'));
  });

  it('moves between months and back to this month', async () => {
    await renderAt('#/history/2026-12');
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() => expect(title()).toBe('November 2026'));
    expect(window.location.hash).toBe('#/history/2026-11');
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() => expect(title()).toBe('October 2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() => expect(title()).toBe('November 2026'));
    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    await waitFor(() => expect(title()).toBe('December 2026'));
    expect(screen.queryByRole('button', { name: 'This month' })).toBeNull();
  });

  it('crosses the year boundary', async () => {
    await renderAt('#/history/2026-01');
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() => expect(title()).toBe('December 2025'));
    expect(window.location.hash).toBe('#/history/2025-12');
  });

  it('opens a tapped day on Today, editable', async () => {
    await log('2026-11-10', 700, 'Soup');
    await renderAt('#/history/2026-11');
    fireEvent.click(
      await within(calendar()).findByRole('button', { name: /November 10, 2026, 700 calories/ }),
    );
    await waitFor(() => expect(window.location.hash).toBe('#/today/2026-11-10'));
    const row = await screen.findByRole('button', { name: /Soup/ });
    fireEvent.click(row);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('tapping today goes to the plain Today route', async () => {
    await renderAt('#/history/2026-12');
    fireEvent.click(await within(calendar()).findByRole('button', { name: /^Today, / }));
    await waitFor(() => expect(window.location.hash).toBe('#/today'));
  });

  it('back returns to the day Today was showing', async () => {
    await renderAt('#/history/2026-10/2026-11-03');
    fireEvent.click(screen.getByRole('button', { name: 'Tue, Nov 3' }));
    await waitFor(() => expect(window.location.hash).toBe('#/today/2026-11-03'));
  });

  it('shows weekly averages per logged day, across month edges', async () => {
    await log('2026-11-29', 1000); // previous month, first row
    await log('2026-12-01', 2000);
    await log('2026-12-03', 2400);
    await log('2026-12-04', 600);
    await log('2026-12-04', 600);
    await renderAt('#/history/2026-12');
    const weeks = screen.getByRole('region', { name: 'Weekly average' });
    const rows = await within(weeks).findAllByRole('listitem');
    expect(rows).toHaveLength(5);
    // (1000 + 2000 + 2400 + 1200) / 4 = 1650
    await waitFor(() => expect(rows[0].textContent).toBe('Nov 29 – Dec 51,650 cal4 days'));
    expect(rows[1].textContent).toBe('Dec 6 – 12Coming up');
    expect(rows[4].textContent).toBe('Dec 27 – Jan 2Coming up');
  });

  it('says "Not logged" for a past week with no entries', async () => {
    await log('2026-11-02', 1800);
    await renderAt('#/history/2026-11');
    const rows = await within(screen.getByRole('region', { name: 'Weekly average' })).findAllByRole(
      'listitem',
    );
    await waitFor(() => expect(rows[0].textContent).toBe('Nov 1 – 71,800 cal1 day'));
    expect(rows[1].textContent).toBe('Nov 8 – 14Not logged');
  });

  it('uses the current goal for every day', async () => {
    await log('2026-11-20', 1900);
    await saveSettings({ dailyCalorieGoal: 1800 });
    await renderAt('#/history/2026-11');
    const cell = await within(calendar()).findByRole('button', { name: /November 20, 2026/ });
    await waitFor(() => expect(cell.getAttribute('data-status')).toBe('over'));
    expect(screen.getByText('Days are compared with your current goal of 1,800.')).toBeTruthy();
  });
});
