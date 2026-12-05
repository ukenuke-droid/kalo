// The current settings, provided once by the app shell (src/app.tsx) so every screen has them
// on its first render, without each screen waiting on its own database read.
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import { DEFAULT_SETTINGS, type Settings } from '../db/model';

export const SettingsContext = createContext<Settings>(DEFAULT_SETTINGS);

export function useAppSettings(): Settings {
  return useContext(SettingsContext);
}
