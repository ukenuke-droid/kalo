import { WeightIcon } from '../components/icons';
import { Placeholder, Screen } from '../components/Screen';

export function Weight() {
  return (
    <Screen title="Weight">
      <Placeholder icon={<WeightIcon />} title="Weigh-ins and trend">
        Your weigh-ins and a smoothed trend line will live here.
      </Placeholder>
    </Screen>
  );
}
