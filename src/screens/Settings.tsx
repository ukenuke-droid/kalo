// Settings. M1: the daily calorie goal. The rest (meals toggle, goal weight, backup, install help,
// about) arrives in M6.
import { useState } from 'preact/hooks';
import { SettingsIcon } from '../components/icons';
import { NumberField } from '../components/NumberField';
import { Placeholder, Screen } from '../components/Screen';
import { saveSettings } from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import { checkGoal, parseNumber } from '../lib/validation';

export function Settings() {
  const settings = useAppSettings();
  return (
    <Screen title="Settings">
      <GoalForm goal={settings.dailyCalorieGoal} />
      <Placeholder icon={<SettingsIcon />} title="More settings soon">
        Backups, meal grouping and app info will live here.
      </Placeholder>
    </Screen>
  );
}

function GoalForm({ goal }: { goal: number }) {
  const [value, setValue] = useState(String(goal));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const changed = parseNumber(value) !== goal;

  const submit = async (e: Event) => {
    e.preventDefault();
    const result = checkGoal(value);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaving(true);
    try {
      await saveSettings({ dailyCalorieGoal: result.value });
      setValue(String(result.value));
      setSaved(true);
    } catch (err) {
      console.error(err);
      setError('That didn’t save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form class="card settings-card" noValidate onSubmit={submit}>
      <NumberField
        label="Daily calorie goal"
        suffix="cal"
        value={value}
        onValue={(next) => {
          setValue(next);
          setError(null);
          setSaved(false);
        }}
        error={error}
      />
      <div class="settings-actions">
        <button type="submit" class="btn btn-primary" disabled={!changed || saving}>
          Save
        </button>
        <p class="save-status" role="status">
          {saved ? 'Saved' : ''}
        </p>
      </div>
    </form>
  );
}
