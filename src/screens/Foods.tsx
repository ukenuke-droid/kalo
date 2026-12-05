import { FoodsIcon } from '../components/icons';
import { Placeholder, Screen } from '../components/Screen';

export function Foods() {
  return (
    <Screen title="Foods">
      <Placeholder icon={<FoodsIcon />} title="Your food library">
        Saved foods and recipes will live here, ready to log in a tap.
      </Placeholder>
    </Screen>
  );
}
