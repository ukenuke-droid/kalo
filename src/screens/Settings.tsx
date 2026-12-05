import { SettingsIcon } from '../components/icons';
import { Placeholder, Screen } from '../components/Screen';

export function Settings() {
  return (
    <Screen title="Settings">
      <Placeholder icon={<SettingsIcon />} title="Make it yours">
        Your daily goal, backups and app info will live here.
      </Placeholder>
    </Screen>
  );
}
