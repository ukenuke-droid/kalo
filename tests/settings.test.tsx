import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import {
  addLogEntry,
  createFood,
  exportAllData,
  getSettingsState,
  saveSettings,
  upsertWeight,
} from '../src/db/repo';
import { buildBackup, serializeBackup } from '../src/lib/backup';
import { setPwaStateForTests } from '../src/lib/pwa';

// Fake only the clock (IndexedDB still needs real timers). Today is Sat Dec 5 2026, 12:30.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
});

/** Files handed to the share sheet. */
let shared: File[] = [];

function mockShare(impl?: () => Promise<void>) {
  shared = [];
  Object.defineProperty(navigator, 'canShare', {
    configurable: true,
    value: () => true,
  });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: vi.fn(async (data: { files: File[] }) => {
      shared.push(...data.files);
      await impl?.();
    }),
  });
}

afterEach(() => {
  // Back to "this browser can't share files".
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'canShare');
  setPwaStateForTests({ updateAvailable: false });
});

async function renderAt(hash: string) {
  window.location.hash = hash;
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main' });
}

async function seed() {
  await saveSettings({ dailyCalorieGoal: 1800, showMeals: false });
  const food = await createFood({ name: 'Greek yogurt', calories: 120, favorite: true });
  await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 120, name: food.name, meal: 'lunch' });
  await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 400, name: 'Pasta', meal: 'dinner' });
  await upsertWeight({ date: '2026-12-05', weightLb: 181.4 });
}

function pickFile(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  fireEvent.change(input);
}

function fileInput(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
}

describe('Settings', () => {
  it('has every section', async () => {
    await saveSettings();
    await renderAt('#/settings');
    for (const name of ['Goals', 'Today', 'Backup', 'Install on iPhone', 'About']) {
      expect(screen.getByText(name, { selector: 'h2, .settings-title' })).toBeTruthy();
    }
    expect(screen.getByText('Never')).toBeTruthy();
    expect(screen.getByText(/Version 0\.6\.0/)).toBeTruthy();
    expect(screen.getByText(/Use Kalo only from its Home Screen icon/)).toBeTruthy();
  });

  it('Group by meals regroups Today', async () => {
    await seed();
    await renderAt('#/settings');
    const toggle = screen.getByRole('switch', { name: /Group by meals/ }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(async () => expect((await getSettingsState()).settings.showMeals).toBe(true));

    await act(() => {
      window.location.hash = '#/today';
    });
    expect(await screen.findByText('Lunch')).toBeTruthy();
    expect(screen.getByText('Dinner')).toBeTruthy();
  });
});

describe('export → delete all → restore (through the UI)', () => {
  it('brings everything back identically', async () => {
    await seed();
    mockShare();
    await renderAt('#/settings');

    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    await screen.findByText('Backup exported');
    expect(shared).toHaveLength(1);
    expect(shared[0].name).toBe('kalo-backup-2026-12-05.json');
    expect(shared[0].type).toBe('application/json');
    expect(await screen.findByText('Today', { selector: 'strong' })).toBeTruthy();
    const before = await exportAllData();

    // Delete all data, with the typed confirm.
    fireEvent.click(screen.getByRole('button', { name: 'Delete all data…' }));
    const sheet = screen.getByRole('dialog');
    const wipe = within(sheet).getByRole('button', { name: 'Delete everything' });
    expect((wipe as HTMLButtonElement).disabled).toBe(true);
    fireEvent.input(within(sheet).getByLabelText(/Type “delete”/), {
      target: { value: 'Delete' },
    });
    fireEvent.click(wipe);
    expect(await screen.findByRole('heading', { name: 'Welcome to Kalo' })).toBeTruthy();
    expect((await exportAllData()).foods).toEqual([]);

    // First run offers the restore (new phone).
    fireEvent.click(screen.getByRole('button', { name: 'Restore from a backup' }));
    pickFile(fileInput(), shared[0]);
    const restore = await screen.findByRole('dialog');
    expect(
      within(restore).getByText('This file has 1 food, 0 recipes, 1 log day and 1 weigh-in.'),
    ).toBeTruthy();
    // Nothing on this phone: a single Restore, no Merge.
    await waitFor(() =>
      expect(within(restore).queryByRole('button', { name: 'Merge with this phone' })).toBeNull(),
    );
    fireEvent.click(within(restore).getByRole('button', { name: 'Restore' }));

    await screen.findByRole('navigation', { name: 'Main' });
    expect(window.location.hash).toBe('#/today');
    await waitFor(async () => expect(await exportAllData()).toStrictEqual(before));
  });

  it('downloads the file when the browser can’t share files', async () => {
    await seed();
    const createObjectURL = vi.fn(() => 'blob:kalo');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicks: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this.download);
    });
    await renderAt('#/settings');

    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    await screen.findByText('Backup downloaded');
    expect(clicks).toEqual(['kalo-backup-2026-12-05.json']);

    const foodLog = screen.getByRole('button', { name: 'Food log' }) as HTMLButtonElement;
    await waitFor(() => expect(foodLog.disabled).toBe(false));
    fireEvent.click(foodLog);
    await waitFor(() => expect(clicks).toContain('kalo-log-2026-12-05.csv'));
    const weighIns = screen.getByRole('button', { name: 'Weigh-ins' }) as HTMLButtonElement;
    await waitFor(() => expect(weighIns.disabled).toBe(false));
    fireEvent.click(weighIns);
    await waitFor(() => expect(clicks).toContain('kalo-weights-2026-12-05.csv'));
    click.mockRestore();
  });

  it('offers a second tap when Safari refuses the share sheet', async () => {
    await seed();
    mockShare(() => Promise.reject(new DOMException('No gesture', 'NotAllowedError')));
    await renderAt('#/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    await screen.findByText('Your file is ready');
    expect((await getSettingsState()).settings.lastBackupAt).toBeUndefined();

    mockShare();
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    await screen.findByText('Backup exported');
    expect(shared).toHaveLength(1);
    expect((await getSettingsState()).settings.lastBackupAt).toBeTruthy();
  });

  it('does not count a cancelled share as a backup', async () => {
    await seed();
    mockShare(() => Promise.reject(new DOMException('Cancelled', 'AbortError')));
    await renderAt('#/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    await waitFor(() => expect(shared).toHaveLength(1));
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Export backup' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    expect(screen.getByText('Never')).toBeTruthy();
  });
});

describe('Restore in Settings', () => {
  async function backupText(mutate: (data: Awaited<ReturnType<typeof exportAllData>>) => void) {
    const data = await exportAllData();
    mutate(data);
    return serializeBackup(buildBackup(data, new Date().toISOString(), 'test'));
  }

  it('merges a modified file (newer edits win, goals stay)', async () => {
    await seed();
    const text = await backupText((data) => {
      data.foods[0] = {
        ...data.foods[0],
        name: 'Skyr',
        updatedAt: '2026-12-05T18:00:00.000Z',
      };
      data.weights.push({
        id: 'w-new',
        date: '2026-12-01',
        weightLb: 183,
        createdAt: '2026-12-01T12:00:00.000Z',
      });
      data.settings = { ...data.settings!, dailyCalorieGoal: 2500 };
    });
    await renderAt('#/settings');

    pickFile(fileInput(), new File([text], 'kalo-backup.json', { type: 'application/json' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText(/2 weigh-ins/)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Merge with this phone' }));

    expect(await screen.findByText('Merged backup: 1 added, 1 updated.')).toBeTruthy();
    const after = await exportAllData();
    expect(after.foods[0].name).toBe('Skyr');
    expect(after.weights).toHaveLength(2);
    expect(after.settings?.dailyCalorieGoal).toBe(1800);
  });

  it('Replace all asks first', async () => {
    await seed();
    const text = await backupText((data) => {
      data.logEntries = [];
      data.settings = { ...data.settings!, dailyCalorieGoal: 2500 };
    });
    await renderAt('#/settings');

    pickFile(fileInput(), new File([text], 'kalo-backup.json'));
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Replace all' }));
    expect(within(sheet).getByText(/Replace everything on this phone/)).toBeTruthy();
    expect((await exportAllData()).logEntries).toHaveLength(2);

    fireEvent.click(within(sheet).getByRole('button', { name: 'Replace all' }));
    expect(await screen.findByText('Backup restored')).toBeTruthy();
    expect((await exportAllData()).logEntries).toHaveLength(0);
    // The goals card shows the restored goal.
    await waitFor(() =>
      expect((screen.getByLabelText('Daily calorie goal') as HTMLInputElement).value).toBe('2500'),
    );
  });

  it('turns away a file that isn’t a backup, changing nothing', async () => {
    await seed();
    const before = await exportAllData();
    await renderAt('#/settings');
    pickFile(fileInput(), new File(['name,calories\nToast,100'], 'foods.csv'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn’t a Kalo backup/);
    expect(screen.queryByRole('dialog')).toBeNull();

    pickFile(
      fileInput(),
      new File([JSON.stringify({ format: 'kalo-backup', version: 99 })], 'future.json'),
    );
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/newer version/));
    expect(await exportAllData()).toStrictEqual(before);
  });
});

describe('Backup reminder on Today', () => {
  it('stays away with no data', async () => {
    await saveSettings();
    await renderAt('#/today');
    await screen.findByText('Nothing logged yet today');
    expect(screen.queryByRole('complementary', { name: 'Backup reminder' })).toBeNull();
  });

  it('shows when never backed up, and “Remind me later” hides it for a week', async () => {
    await seed();
    await renderAt('#/today');
    const nudge = await screen.findByRole('complementary', { name: 'Backup reminder' });
    expect(within(nudge).getByText(/only on this phone/)).toBeTruthy();
    fireEvent.click(within(nudge).getByRole('button', { name: 'Remind me later' }));
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Backup reminder' })).toBeNull(),
    );
    expect((await getSettingsState()).settings.backupNudgeSnoozedUntil).toBe('2026-12-12');
  });

  it('shows for an old backup and exports in one tap', async () => {
    await seed();
    await saveSettings({ lastBackupAt: new Date(2026, 10, 15, 9).toISOString() });
    mockShare();
    await renderAt('#/today');
    const nudge = await screen.findByRole('complementary', { name: 'Backup reminder' });
    expect(within(nudge).getByText(/20 days ago/)).toBeTruthy();
    fireEvent.click(within(nudge).getByRole('button', { name: 'Back up now' }));
    await screen.findByText('Backup exported');
    expect(shared).toHaveLength(1);
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Backup reminder' })).toBeNull(),
    );
  });

  it('stays hidden after a recent backup', async () => {
    await seed();
    await saveSettings({ lastBackupAt: new Date(2026, 10, 25, 9).toISOString() });
    await renderAt('#/today');
    await screen.findByText('Pasta');
    expect(screen.queryByRole('complementary', { name: 'Backup reminder' })).toBeNull();
  });
});

describe('Update toast', () => {
  it('appears when a new version is waiting and can be put off', async () => {
    await saveSettings();
    await renderAt('#/today');
    expect(screen.queryByText('Update available')).toBeNull();
    act(() => setPwaStateForTests({ updateAvailable: true }));
    expect(await screen.findByText('Update available')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('Update available')).toBeNull();
  });
});
