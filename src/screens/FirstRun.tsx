// First run: one screen asking for the daily calorie goal. Skippable (default 2,000).
import { useEffect, useRef, useState } from 'preact/hooks';
import { NumberField } from '../components/NumberField';
import { DEFAULT_DAILY_GOAL } from '../db/model';
import { saveSettings } from '../db/repo';
import { formatCalories } from '../lib/calories';
import { replaceRoute } from '../lib/router';
import { checkGoal } from '../lib/validation';
import { RestoreBackup } from './RestoreBackup';

export function FirstRun() {
  const [goal, setGoal] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  const finish = async (dailyCalorieGoal?: number) => {
    if (saving) return;
    setSaving(true);
    try {
      // Land on Today once settings exist (the shell swaps this screen out by itself).
      replaceRoute('today');
      await saveSettings(dailyCalorieGoal === undefined ? {} : { dailyCalorieGoal });
    } catch (err) {
      console.error(err);
      setError('That didn’t save. Please try again.');
      setSaving(false);
    }
  };

  const submit = (e: Event) => {
    e.preventDefault();
    const result = checkGoal(goal);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    void finish(result.value);
  };

  return (
    <main class="screen first-run">
      <div class="first-run-badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="32" height="32">
          <path
            d="M12 20c0-5 1.5-9 6.5-11-1 5-3 8.5-6.5 11Zm0 0c0-3.5-1-6.5-5-8 .5 3.5 2 6.5 5 8Z"
            fill="currentColor"
          />
        </svg>
      </div>
      <h1 class="screen-title" tabIndex={-1} ref={titleRef}>
        Welcome to Kalo
      </h1>
      <p class="first-run-lead">
        What’s your daily calorie goal? You can change it anytime in Settings.
      </p>
      <form noValidate onSubmit={submit}>
        <NumberField
          label="Daily calorie goal"
          large
          suffix="cal"
          placeholder={formatCalories(DEFAULT_DAILY_GOAL)}
          value={goal}
          onValue={(value) => {
            setGoal(value);
            setError(null);
          }}
          error={error}
        />
        <div class="form-actions">
          <button type="submit" class="btn btn-primary btn-block" disabled={saving}>
            Save goal
          </button>
          <button
            type="button"
            class="btn btn-quiet btn-block"
            disabled={saving}
            onClick={() => void finish()}
          >
            Skip for now (use {formatCalories(DEFAULT_DAILY_GOAL)})
          </button>
        </div>
      </form>
      <div class="first-run-restore">
        <RestoreBackup
          variant="quiet"
          label="Restore from a backup"
          onRestored={() => replaceRoute('today')}
        />
      </div>
      <p class="first-run-note">
        Your data stays on this device. On iPhone, open Kalo from its Home Screen icon: Safari tabs
        keep separate data.
      </p>
    </main>
  );
}
