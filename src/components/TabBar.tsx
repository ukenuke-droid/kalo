import type { ComponentType, SVGAttributes } from 'preact';
import { href } from '../lib/router';
import { FoodsIcon, SettingsIcon, TodayIcon, WeightIcon } from './icons';

export type TabId = 'today' | 'foods' | 'weight' | 'settings';

interface TabDef {
  id: TabId;
  label: string;
  Icon: ComponentType<SVGAttributes<SVGSVGElement>>;
}

export const TABS: readonly TabDef[] = [
  { id: 'today', label: 'Today', Icon: TodayIcon },
  { id: 'foods', label: 'Foods', Icon: FoodsIcon },
  { id: 'weight', label: 'Weight', Icon: WeightIcon },
  { id: 'settings', label: 'Settings', Icon: SettingsIcon },
];

export function TabBar({ active }: { active: TabId }) {
  return (
    <nav class="tabbar" aria-label="Main">
      {TABS.map(({ id, label, Icon }) => (
        <a key={id} class="tab" href={href(id)} aria-current={id === active ? 'page' : undefined}>
          <Icon />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}
