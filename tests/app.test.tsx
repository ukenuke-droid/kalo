import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app';
import { getSettingsState, saveSettings } from '../src/db/repo';

function currentTab() {
  return screen.getByRole('navigation', { name: 'Main' }).querySelector('[aria-current="page"]');
}

function heading() {
  return screen.getByRole('heading', { level: 1 }).textContent;
}

describe('First run', () => {
  it('asks for the goal, and Skip lands on Today with 2,000', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Welcome to Kalo' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /skip/i }));

    await screen.findByRole('navigation', { name: 'Main' });
    expect(heading()).toBe('Today');
    expect((await screen.findByText('Goal')).nextElementSibling?.textContent).toBe('2,000');
    expect((await getSettingsState()).firstRun).toBe(false);
  });

  it('saves the goal that was typed', async () => {
    render(<App />);
    const field = await screen.findByLabelText('Daily calorie goal');
    fireEvent.input(field, { target: { value: '1800' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));

    await screen.findByRole('navigation', { name: 'Main' });
    expect((await screen.findByText('Goal')).nextElementSibling?.textContent).toBe('1,800');
  });

  it('shows an inline error instead of saving a goal out of range', async () => {
    render(<App />);
    const field = await screen.findByLabelText('Daily calorie goal');
    fireEvent.input(field, { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));

    expect(await screen.findByText('Pick a goal from 500 to 10,000.')).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect((await getSettingsState()).firstRun).toBe(true);
  });
});

describe('App shell', () => {
  async function renderReady() {
    await saveSettings();
    render(<App />);
    await screen.findByRole('navigation', { name: 'Main' });
  }

  it('shows the four tabs and opens on Today', async () => {
    await renderReady();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const labels = Array.from(nav.querySelectorAll('a'), (a) => a.textContent);
    expect(labels).toEqual(['Today', 'Foods', 'Weight', 'Settings']);
    expect(heading()).toBe('Today');
    expect(currentTab()?.textContent).toBe('Today');
  });

  it('switches screens when the hash changes', async () => {
    await renderReady();
    window.location.hash = '#/weight';
    fireEvent(window, new HashChangeEvent('hashchange'));
    await waitFor(() => expect(heading()).toBe('Weight'));
    expect(currentTab()?.textContent).toBe('Weight');
    expect(screen.getByRole('link', { name: 'Weight' }).getAttribute('href')).toBe('#/weight');
  });

  it('falls back to Today for an unknown route', async () => {
    window.location.hash = '#/nope';
    await renderReady();
    expect(heading()).toBe('Today');
    expect(currentTab()?.textContent).toBe('Today');
  });

  it('changes the goal from Settings', async () => {
    window.location.hash = '#/settings';
    await renderReady();
    const field = screen.getByLabelText('Daily calorie goal') as HTMLInputElement;
    expect(field.value).toBe('2000');
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.input(field, { target: { value: '2,200' } });
    fireEvent.click(save);
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect((await getSettingsState()).settings.dailyCalorieGoal).toBe(2200);
  });
});
