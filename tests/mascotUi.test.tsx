// Bean on screen: tap → wiggle + bubble, quiet mode, turning it off, renaming, the hidden mood
// preview in Settings, reacting to a log entry on Today, and the settings surviving a backup.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import {
  addLogEntry,
  clearAllData,
  exportAllData,
  getSettings,
  importBackup,
  saveSettings,
} from '../src/db/repo';
import { mascotPrefs } from '../src/db/model';
import { buildBackup, mergeBackupData, parseBackup, serializeBackup } from '../src/lib/backup';
import { LINES } from '../src/mascot/lines';
import { BUBBLE_MS, Mascot } from '../src/mascot/Mascot';
import { MOODS } from '../src/mascot/moods';

function bean(name = /^Bean /) {
  return screen.getByRole('button', { name });
}

function bubbleText(): string | null {
  return document.querySelector('.mascot-bubble-text')?.textContent ?? null;
}

describe('Mascot component', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('tap → wiggle and a speech bubble with a line from the mood’s pool', () => {
    vi.useFakeTimers();
    render(<Mascot mood="cozy" name="Bean" />);
    const button = bean(/^Bean is cozy$/);
    expect(bubbleText()).toBeNull();

    fireEvent.click(button);
    expect(button.querySelector('.mascot-wiggle')!.className).toContain('is-wiggling');
    const first = bubbleText();
    expect(LINES.cozy).toContain(first);
    expect(document.querySelector('.mascot-bubble-name')!.textContent).toBe('Bean');

    // A second tap says something else and restarts the wiggle.
    fireEvent.click(button);
    expect(bubbleText()).not.toBe(first);
    expect(LINES.cozy).toContain(bubbleText());

    act(() => {
      vi.advanceTimersByTime(BUBBLE_MS + 10);
    });
    expect(bubbleText()).toBeNull();
    expect(button.querySelector('.mascot-wiggle')!.className).not.toContain('is-wiggling');
  });

  it('quiet mode: wiggles but never shows a bubble', () => {
    render(<Mascot mood="happy" name="Bean" quiet />);
    fireEvent.click(bean(/^Bean is happy$/));
    expect(document.querySelector('.mascot-wiggle')!.className).toContain('is-wiggling');
    expect(document.querySelector('.mascot-bubble')).toBeNull();
    expect(document.querySelector('[aria-live]')).toBeNull();
  });

  it('renders one SVG asset per mood, with the mood on the wrapper for the CSS', () => {
    for (const mood of MOODS) {
      const { container, unmount } = render(<Mascot mood={mood} name="Bean" />);
      const svg = container.querySelector('.mascot-art svg')!;
      expect(svg.getAttribute('viewBox')).toBe('0 0 120 120');
      expect(svg.getAttribute('class')).toContain(`bean--${mood}`);
      expect(container.querySelector('.mascot')!.getAttribute('data-mood')).toBe(mood);
      unmount();
    }
  });

  it('a new mood closes the old mood’s bubble', () => {
    const { rerender } = render(<Mascot mood="idle" name="Bean" />);
    fireEvent.click(bean());
    expect(bubbleText()).not.toBeNull();
    rerender(<Mascot mood="happy" name="Bean" />);
    expect(bubbleText()).toBeNull();
  });
});

// Fake only the clock (IndexedDB needs real timers). Today is Sat Dec 5 2026, 12:30.
async function renderAt(hash: string) {
  window.location.hash = hash;
  render(<App />);
  await screen.findByRole('navigation', { name: 'Main' });
}

describe('Bean on Today', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 5, 12, 30));
    await saveSettings({ dailyCalorieGoal: 2000 });
  });

  it('sits in the summary card and reacts to logging: first log → cheer, next → happy', async () => {
    await renderAt('#/today');
    const summary = screen.getByRole('region', { name: 'Day summary' });
    expect(
      await within(summary).findByRole('button', { name: 'Bean is hanging out' }),
    ).toBeTruthy();

    const logQuick = async (calories: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.input(within(dialog).getByLabelText('Calories'), { target: { value: calories } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    };

    await logQuick('350');
    expect(await screen.findByRole('button', { name: 'Bean is cheering' })).toBeTruthy();
    await logQuick('200');
    expect(await screen.findByRole('button', { name: 'Bean is happy' })).toBeTruthy();

    // Two minutes later the reaction is over (the mascot re-checks on its own timer; a re-render
    // from any data change does the same).
    vi.setSystemTime(new Date(2026, 11, 5, 12, 33));
    await addLogEntry({ date: '2026-12-04', caloriesPerUnit: 100 });
    expect(await screen.findByRole('button', { name: 'Bean is hanging out' })).toBeTruthy();
  });

  it('is cozy over the goal, with supportive lines', async () => {
    await addLogEntry({ date: '2026-12-05', caloriesPerUnit: 2500, name: 'Feast' });
    vi.setSystemTime(new Date(2026, 11, 5, 13, 30)); // the log reaction is long over
    await renderAt('#/today');
    fireEvent.click(await screen.findByRole('button', { name: 'Bean is cozy' }));
    expect(LINES.cozy).toContain(bubbleText());
  });

  it('only shows on today, not on other days', async () => {
    await renderAt('#/today/2026-12-03');
    await screen.findByRole('region', { name: 'Day summary' });
    expect(screen.queryByRole('button', { name: /^Bean / })).toBeNull();
  });

  it('can be turned off, renamed and made quiet in Settings', async () => {
    await renderAt('#/settings');
    const card = screen.getByRole('region', { name: 'Mascot' });

    // Rename (saved on Enter / leaving the field).
    const nameField = within(card).getByLabelText('Name');
    fireEvent.input(nameField, { target: { value: '  Pip  ' } });
    fireEvent.blur(nameField);
    await waitFor(async () => expect((await getSettings()).mascotName).toBe('Pip'));
    expect(await within(card).findByRole('switch', { name: 'Show Pip' })).toBeTruthy();

    // Quiet mode.
    fireEvent.click(within(card).getByRole('switch', { name: 'Quiet mode' }));
    await waitFor(async () => expect((await getSettings()).mascotQuiet).toBe(true));

    window.location.hash = '#/today';
    const pip = await screen.findByRole('button', { name: 'Pip is hanging out' });
    fireEvent.click(pip);
    expect(document.querySelector('.mascot-bubble')).toBeNull();

    // Blank name → back to Bean.
    window.location.hash = '#/settings';
    const field = await screen.findByLabelText('Name');
    fireEvent.input(field, { target: { value: '' } });
    fireEvent.submit(field.closest('form')!);
    await waitFor(async () => expect((await getSettings()).mascotName).toBeUndefined());

    // Off.
    fireEvent.click(await screen.findByRole('switch', { name: 'Show Bean' }));
    await waitFor(async () => expect((await getSettings()).mascotEnabled).toBe(false));
    expect(screen.queryByLabelText('Name')).toBeNull();
    window.location.hash = '#/today';
    await screen.findByRole('region', { name: 'Day summary' });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /is hanging out/ })).toBeNull(),
    );

    // On again: the key is removed (absent = on).
    window.location.hash = '#/settings';
    fireEvent.click(await screen.findByRole('switch', { name: 'Show Bean' }));
    await waitFor(async () => expect('mascotEnabled' in (await getSettings())).toBe(false));
  });

  it('the hidden debug toggle previews every mood (5 taps on the version)', async () => {
    await renderAt('#/settings');
    const version = screen.getByText(/^Version /);
    for (let i = 0; i < 4; i++) fireEvent.click(version);
    expect(screen.queryByRole('region', { name: 'Mascot preview' })).toBeNull();
    fireEvent.click(version);

    const preview = screen.getByRole('region', { name: 'Mascot preview' });
    for (const mood of MOODS) {
      fireEvent.click(within(preview).getByRole('button', { name: mood }));
      expect(within(preview).getByRole('button', { name: mood }).getAttribute('aria-pressed')).toBe(
        'true',
      );
      const mascot = preview.querySelector('.mascot')!;
      expect(mascot.getAttribute('data-mood')).toBe(mood);
      fireEvent.click(within(preview).getByRole('button', { name: /^Bean is / }));
      expect(LINES[mood]).toContain(bubbleText());
    }
    fireEvent.click(within(preview).getByRole('button', { name: 'Hide preview' }));
    expect(screen.queryByRole('region', { name: 'Mascot preview' })).toBeNull();
  });
});

describe('mascot settings', () => {
  it('default to on, "Bean", not quiet', async () => {
    await saveSettings();
    expect(mascotPrefs(await getSettings())).toEqual({ enabled: true, name: 'Bean', quiet: false });
  });

  it('refuse a name over 20 characters', async () => {
    await expect(saveSettings({ mascotName: 'x'.repeat(21) })).rejects.toThrow(RangeError);
  });

  it('survive backup export → wipe → import (replace)', async () => {
    await saveSettings({ mascotEnabled: false, mascotName: 'Pip', mascotQuiet: true });
    const file = buildBackup(await exportAllData(), new Date().toISOString(), 'test');
    const text = serializeBackup(file);
    await clearAllData();
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await importBackup(parsed.file, 'replace');
    expect(await getSettings()).toMatchObject({
      mascotEnabled: false,
      mascotName: 'Pip',
      mascotQuiet: true,
    });
    expect(await getSettings()).toStrictEqual(file.data.settings);
  });

  it('merge keeps this phone’s mascot settings; a fresh phone takes the file’s', async () => {
    await saveSettings({ mascotName: 'Pip' });
    const file = buildBackup(await exportAllData(), new Date().toISOString(), 'test');
    const phone = await exportAllData();
    phone.settings = { ...phone.settings!, mascotName: 'Sprout', mascotQuiet: true };
    expect(mergeBackupData(phone, file.data).data.settings).toMatchObject({
      mascotName: 'Sprout',
      mascotQuiet: true,
    });
    const fresh = mergeBackupData({ ...phone, settings: undefined }, file.data).data.settings;
    expect(fresh?.mascotName).toBe('Pip');
  });

  it('older backups without mascot fields load with the defaults', async () => {
    await saveSettings();
    const file = buildBackup(await exportAllData(), new Date().toISOString(), 'test');
    const parsed = parseBackup(serializeBackup(file));
    if (!parsed.ok) throw new Error(parsed.error);
    const settings = parsed.file.data.settings!;
    expect('mascotEnabled' in settings || 'mascotName' in settings).toBe(false);
    expect(mascotPrefs(settings)).toEqual({ enabled: true, name: 'Bean', quiet: false });
  });

  it('a backup with bad mascot fields is rejected as damaged', async () => {
    await saveSettings();
    const file = buildBackup(await exportAllData(), new Date().toISOString(), 'test');
    const bad = [
      { mascotEnabled: 'yes' },
      { mascotQuiet: 1 },
      { mascotName: '' },
      { mascotName: 'x'.repeat(21) },
      { mascotName: 42 },
    ];
    for (const patch of bad) {
      const broken = {
        ...file,
        data: { ...file.data, settings: { ...file.data.settings, ...patch } },
      };
      expect(parseBackup(JSON.stringify(broken)).ok, JSON.stringify(patch)).toBe(false);
    }
  });
});
