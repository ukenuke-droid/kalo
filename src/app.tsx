// App shell: first-run gate, hash router + bottom tab bar, settings context, toasts.
import type { ComponentType } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { TabBar, type TabId } from './components/TabBar';
import { ToastHost } from './components/Toast';
import { UpdateToast } from './components/UpdateToast';
import { useSettingsState } from './db/repo';
import { SettingsContext } from './lib/appSettings';
import { useHashRoute } from './lib/router';
import { FirstRun } from './screens/FirstRun';
import { Foods } from './screens/Foods';
import { History } from './screens/History';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { Weight } from './screens/Weight';

/** Every screen gets the route params (e.g. Today's date in #/today/2026-01-31). */
export interface ScreenProps {
  params: string[];
}

interface RouteDef {
  screen: ComponentType<ScreenProps>;
  /** The tab shown as active (History lives under Today). */
  tab: TabId;
}

const ROUTES: Record<string, RouteDef> = {
  today: { screen: Today, tab: 'today' },
  history: { screen: History, tab: 'today' },
  foods: { screen: Foods, tab: 'foods' },
  weight: { screen: Weight, tab: 'weight' },
  settings: { screen: Settings, tab: 'settings' },
};

export function App() {
  const settingsState = useSettingsState();
  const route = useHashRoute();
  // Unknown routes fall back to Today.
  const known = Object.hasOwn(ROUTES, route.name);
  const name = known ? route.name : 'today';
  const { screen: ScreenComponent, tab } = ROUTES[name];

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
  }, [name]);

  if (settingsState.error) return <StorageError />;
  // Still opening the database (a few ms): show the plain background.
  if (!settingsState.data) return null;
  if (settingsState.data.firstRun) return <FirstRun />;

  return (
    <SettingsContext.Provider value={settingsState.data.settings}>
      <ScreenComponent params={known ? route.params : []} />
      <TabBar active={tab} />
      <ToastHost>
        <UpdateToast />
      </ToastHost>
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
