import { useEffect, useState } from 'preact/hooks';
import { msUntilNextDay, todayKey, type DateKey } from './dates';

/**
 * Today's local day, kept current: it rolls over at local midnight while the app stays open, and
 * is re-checked whenever the app comes back to the foreground (timers don't run while an iPhone
 * app is suspended, so the wake-up check is what catches "opened again the next morning").
 */
export function useTodayKey(): DateKey {
  const [today, setToday] = useState(() => todayKey());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = () => {
      // Same string → Preact skips the re-render.
      setToday(todayKey());
      clearTimeout(timer);
      // A second past midnight, so the new day has definitely started.
      timer = setTimeout(check, msUntilNextDay() + 1000);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };

    check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, []);

  return today;
}
