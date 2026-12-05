// App shell: hash router + bottom tab bar.
import type { ComponentType } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { TabBar, type TabId } from './components/TabBar';
import { useHashRoute } from './lib/router';
import { Foods } from './screens/Foods';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { Weight } from './screens/Weight';

const SCREENS: Record<TabId, ComponentType> = {
  today: Today,
  foods: Foods,
  weight: Weight,
  settings: Settings,
};

function isTab(name: string): name is TabId {
  return Object.hasOwn(SCREENS, name);
}

export function App() {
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

  return (
    <>
      <ScreenComponent />
      <TabBar active={tab} />
    </>
  );
}
