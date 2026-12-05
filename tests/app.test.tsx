import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app';

function currentTab() {
  return screen.getByRole('navigation', { name: 'Main' }).querySelector('[aria-current="page"]');
}

describe('App shell', () => {
  it('shows the four tabs and opens on Today', () => {
    render(<App />);
    const labels = screen.getAllByRole('link').map((a) => a.textContent);
    expect(labels).toEqual(['Today', 'Foods', 'Weight', 'Settings']);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Today');
    expect(currentTab()?.textContent).toBe('Today');
  });

  it('switches screens when the hash changes', async () => {
    render(<App />);
    window.location.hash = '#/weight';
    fireEvent(window, new HashChangeEvent('hashchange'));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Weight'),
    );
    expect(currentTab()?.textContent).toBe('Weight');
    expect(screen.getByRole('link', { name: 'Weight' }).getAttribute('href')).toBe('#/weight');
  });

  it('falls back to Today for an unknown route', () => {
    window.location.hash = '#/nope';
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Today');
    expect(currentTab()?.textContent).toBe('Today');
  });
});
