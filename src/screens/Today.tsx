import { TodayIcon } from '../components/icons';
import { Placeholder, Screen } from '../components/Screen';

export function Today() {
  return (
    <Screen title="Today">
      <Placeholder icon={<TodayIcon />} title="Your day, at a glance">
        Your calories for today and a quick way to add food will live here.
      </Placeholder>
    </Screen>
  );
}
