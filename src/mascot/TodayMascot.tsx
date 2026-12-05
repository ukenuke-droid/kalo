// Bean on Today: reads the live mascot inputs, works out the mood (moods.ts) and re-checks it as
// time passes (reactions end, sleepy hours start).
import { useEffect, useState } from 'preact/hooks';
import { mascotPrefs, type Settings } from '../db/model';
import { useMascotSnapshot } from '../db/repo';
import type { DateKey } from '../lib/dates';
import { Mascot } from './Mascot';
import { selectMood } from './moods';

/** Re-check the mood this often even when nothing changes (clock-based moods). */
const TICK_MS = 30_000;

export function TodayMascot({ today, settings }: { today: DateKey; settings: Settings }) {
  const snapshot = useMascotSnapshot(today);
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const prefs = mascotPrefs(settings);
  const result = snapshot
    ? selectMood({
        now: new Date(),
        goal: settings.dailyCalorieGoal,
        goalWeightLb: settings.goalWeightLb,
        today: snapshot.today,
        yesterday: snapshot.yesterday,
        loggedDates: snapshot.loggedDates,
        weights: snapshot.weights,
      })
    : null;
  const until = result?.until;

  // Wake up right when a reaction ends.
  useEffect(() => {
    if (until === undefined) return;
    const id = window.setTimeout(() => setTick((n) => n + 1), Math.max(0, until - Date.now()) + 50);
    return () => window.clearTimeout(id);
  }, [until]);

  if (!result) return <div class="mascot mascot--loading" aria-hidden="true" />;
  return <Mascot mood={result.mood} name={prefs.name} quiet={prefs.quiet} />;
}
