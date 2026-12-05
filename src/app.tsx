// App shell: first-run gate, hash router + bottom tab bar, settings context, toasts.
import type { ComponentType } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { TabBar, type TabId } from './components/TabBar';
import { ToastHost } from './components/Toast';
import { useSettingsState } from './db/repo';
import { SettingsContext } from './lib/appSettings';
import { useHashRoute } from './lib/router';
import { FirstRun } from './screens/FirstRun';
import { Foods } from './screens/Foods';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { Weight } from './screens/Weight';

/** Every screen gets the route params (e.g. Today's date in #/today/2026-01-31). */
export interface ScreenProps {
  params: string[];
}

const SCREENS: Record<TabId, ComponentType<ScreenProps>> = {
  today: Today,
  foods: Foods,
  weight: Weight,
  settings: Settings,
};

function isTab(name: string): name is TabId {
  return Object.hasOwn(SCREENS, name);
}

export function App() {
  const settingsState = useSettingsState();
  const route = useHashRoute();
  // Unknown routes fall back to Today.
  const tab: TabId = isTab(route.name) ? route.name : 'today';
  const ScreenComponent = SCREENS[tab];

  // On navigation (not first load): start the new screen at the top and move focus to its
  // title so screen readers announce it.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('.screen-title')?.focus({ preventScroll: true });
  }, [tab]);

  if (settingsState.error) return <StorageError />;
  // Still opening the database (a few ms): show the plain background.
  if (!settingsState.data) return null;
  if (settingsState.data.firstRun) return <FirstRun />;

  return (
    <SettingsContext.Provider value={settingsState.data.settings}>
      <ScreenComponent params={tab === route.name ? route.params : []} />
      <TabBar active={tab} />
      <ToastHost />
    </SettingsContext.Provider>
  );
}

function StorageError() {
  return (
    <main class="screen">
      <section class="card placeholder">
        <h1 class="placeholder-title">Kalo can’t open its storage</h1>
        <p class="placeholder-text">
          Close the app completely and open it again. If you’re in a private browsing window, open
          Kalo from its Home Screen icon instead.
        </p>
      </section>
    </main>
  );
}
