// Settings. M1: the daily calorie goal; M5: the optional goal weight. The rest (meals toggle,
// backup, install help, about) arrives in M6.
import { useState } from 'preact/hooks';
import { SettingsIcon } from '../components/icons';
import { NumberField } from '../components/NumberField';
import { Placeholder, Screen } from '../components/Screen';
import { saveSettings } from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import { checkGoal, checkGoalWeight, parseNumber } from '../lib/validation';
import { weightInputText } from '../lib/weight';

export function Settings() {
  const settings = useAppSettings();
  return (
    <Screen title="Settings">
      <GoalsForm goal={settings.dailyCalorieGoal} goalWeight={settings.goalWeightLb} />
      <Placeholder icon={<SettingsIcon />} title="More settings soon">
        Backups, meal grouping and app info will live here.
      </Placeholder>
    </Screen>
  );
}

/** Daily calorie goal + the optional goal weight (blank = none), saved together. */
function GoalsForm({ goal, goalWeight }: { goal: number; goalWeight: number | undefined }) {
  const [value, setValue] = useState(String(goal));
  const [weightValue, setWeightValue] = useState(
    goalWeight === undefined ? '' : weightInputText(goalWeight),
  );
  const [error, setError] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const parsedWeight = weightValue.trim() === '' ? undefined : parseNumber(weightValue);
  const changed = parseNumber(value) !== goal || parsedWeight !== goalWeight;

  const edited = () => {
    setSaved(false);
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    const result = checkGoal(value);
    const weightResult = checkGoalWeight(weightValue);
    setError(result.ok ? null : result.error);
    setWeightError(weightResult.ok ? null : weightResult.error);
    if (!result.ok || !weightResult.ok) return;
    setSaving(true);
    try {
      await saveSettings({
        dailyCalorieGoal: result.value,
        goalWeightLb: weightResult.value ?? undefined,
      });
      setValue(String(result.value));
      setWeightValue(weightResult.value === null ? '' : weightInputText(weightResult.value));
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
          edited();
        }}
        error={error}
      />
      <NumberField
        label="Goal weight (optional)"
        inputMode="decimal"
        suffix="lb"
        placeholder="None"
        value={weightValue}
        onValue={(next) => {
          setWeightValue(next);
          setWeightError(null);
          edited();
        }}
        error={weightError}
        hint="Shown on the Weight chart. Leave blank for none."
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
