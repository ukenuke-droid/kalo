// Settings (PROJECT.md §5.6): goals, meal grouping, backup / restore / CSV, install help, about,
// and (out of the way at the bottom) delete all data.
import { useEffect, useRef, useState } from 'preact/hooks';
import { BottomSheet } from '../components/BottomSheet';
import { NumberField } from '../components/NumberField';
import { Screen } from '../components/Screen';
import { Switch } from '../components/Switch';
import { TextField } from '../components/TextField';
import { usePwaState } from '../components/UpdateToast';
import {
  MASCOT_DEFAULT_NAME,
  MASCOT_NAME_MAX,
  mascotPrefs,
  type Settings as SettingsRow,
} from '../db/model';
import { clearAllData, saveSettings } from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import { lastBackupText } from '../lib/backup';
import { formatFullDate, toDateKey } from '../lib/dates';
import { applyUpdate } from '../lib/pwa';
import { replaceRoute } from '../lib/router';
import { getStorageStatus, subscribeStorageStatus, type StorageStatus } from '../lib/storage';
import { useTodayKey } from '../lib/useToday';
import { checkGoal, checkGoalWeight, parseNumber } from '../lib/validation';
import { weightInputText } from '../lib/weight';
import { Mascot } from '../mascot/Mascot';
import { MOODS, type Mood } from '../mascot/moods';
import { APP_VERSION, exportBackup, exportCsv } from './backupActions';
import { RestoreBackup } from './RestoreBackup';

export function Settings() {
  const settings = useAppSettings();
  // Hidden debug card: tap the version in About 5 times (see PROGRESS.md, M6b).
  const [debug, setDebug] = useState(false);
  return (
    <Screen title="Settings">
      <GoalsForm goal={settings.dailyCalorieGoal} goalWeight={settings.goalWeightLb} />
      <section class="card settings-card" aria-labelledby="settings-today">
        <h2 id="settings-today" class="settings-title">
          Today
        </h2>
        <Switch
          label="Group by meals"
          hint="Sort each day into breakfast, lunch, dinner and snacks."
          checked={settings.showMeals}
          onChange={(showMeals) => void saveSettings({ showMeals })}
        />
      </section>
      <MascotCard settings={settings} />
      <BackupCard lastBackupAt={settings.lastBackupAt} />
      <InstallHelp />
      <About onSecret={() => setDebug(true)} />
      {debug && <MascotPreview settings={settings} onClose={() => setDebug(false)} />}
      <DeleteAllData />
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

  // A restore can change the goals underneath the form: show the new values. (Compared with
  // the last values seen, so the first render never overwrites what's being typed.)
  const shown = useRef({ goal, goalWeight });
  useEffect(() => {
    if (shown.current.goal === goal && shown.current.goalWeight === goalWeight) return;
    shown.current = { goal, goalWeight };
    setValue(String(goal));
    setWeightValue(goalWeight === undefined ? '' : weightInputText(goalWeight));
  }, [goal, goalWeight]);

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
    // Our own save isn't an outside change: don't let the effect above reset the fields.
    shown.current = { goal: result.value, goalWeight: weightResult.value ?? undefined };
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
    <form class="card settings-card" noValidate onSubmit={submit} aria-labelledby="settings-goals">
      <h2 id="settings-goals" class="settings-title">
        Goals
      </h2>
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

/** Bean on/off, name and quiet mode (PROJECT.md §6b). */
function MascotCard({ settings }: { settings: SettingsRow }) {
  const prefs = mascotPrefs(settings);
  const stored = settings.mascotName ?? '';
  const [name, setName] = useState(stored);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A restore can change the name underneath the field (same pattern as the goals form).
  const shown = useRef(stored);
  useEffect(() => {
    if (shown.current === stored) return;
    shown.current = stored;
    setName(stored);
  }, [stored]);

  const saveName = async () => {
    const next = name.trim();
    if (next === stored) {
      setName(next);
      return;
    }
    if (next.length > MASCOT_NAME_MAX) {
      setError(`Keep it to ${MASCOT_NAME_MAX} characters.`);
      return;
    }
    shown.current = next;
    try {
      await saveSettings({ mascotName: next });
      setName(next);
      setStatus(next === '' ? `Back to ${MASCOT_DEFAULT_NAME}` : 'Saved');
    } catch (err) {
      console.error(err);
      setError('That didn’t save. Please try again.');
    }
  };

  return (
    <section class="card settings-card" aria-labelledby="settings-mascot">
      <h2 id="settings-mascot" class="settings-title">
        Mascot
      </h2>
      <Switch
        label={`Show ${prefs.name}`}
        hint="A little friend on Today who cheers on your logging."
        checked={prefs.enabled}
        onChange={(on) => void saveSettings({ mascotEnabled: on ? undefined : false })}
      />
      {prefs.enabled && (
        <>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void saveName();
            }}
          >
            <TextField
              label="Name"
              value={name}
              placeholder={MASCOT_DEFAULT_NAME}
              maxLength={MASCOT_NAME_MAX}
              onValue={(next) => {
                setName(next);
                setError(null);
                setStatus(null);
              }}
              onBlur={() => void saveName()}
              error={error}
            />
          </form>
          <p class="save-status" role="status">
            {status ?? ''}
          </p>
          <Switch
            label="Quiet mode"
            hint={`${prefs.name} still moves, but doesn’t show speech bubbles.`}
            checked={prefs.quiet}
            onChange={(quiet) => void saveSettings({ mascotQuiet: quiet ? true : undefined })}
          />
        </>
      )}
    </section>
  );
}

/** Hidden debug card: preview every mood (revealed from About). */
function MascotPreview({ settings, onClose }: { settings: SettingsRow; onClose: () => void }) {
  const prefs = mascotPrefs(settings);
  const [mood, setMood] = useState<Mood>('idle');
  return (
    <section class="card settings-card" aria-labelledby="settings-mascot-preview">
      <h2 id="settings-mascot-preview" class="settings-title">
        Mascot preview
      </h2>
      <p class="settings-text">Debug: pick a mood, then tap {prefs.name}.</p>
      <div class="mood-picker" role="group" aria-label="Mood">
        {MOODS.map((m) => (
          <button
            key={m}
            type="button"
            class="pill"
            aria-pressed={m === mood ? 'true' : 'false'}
            onClick={() => setMood(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <div class="mascot-preview">
        <Mascot mood={mood} name={prefs.name} quiet={prefs.quiet} size="large" />
      </div>
      <button type="button" class="btn btn-secondary" onClick={onClose}>
        Hide preview
      </button>
    </section>
  );
}

function useStorageStatus(): StorageStatus {
  const [status, setStatus] = useState(getStorageStatus);
  useEffect(() => {
    setStatus(getStorageStatus());
    return subscribeStorageStatus(setStatus);
  }, []);
  return status;
}

const STORAGE_TEXT: Record<StorageStatus, string | null> = {
  persisted: 'This phone keeps Kalo’s data until you delete the app.',
  'best-effort': 'If the phone runs very low on space, iOS may clear Kalo’s data. Keep a backup.',
  unknown: null,
};

function BackupCard({ lastBackupAt }: { lastBackupAt: string | undefined }) {
  const today = useTodayKey();
  const storage = useStorageStatus();
  const [busy, setBusy] = useState<null | 'backup' | 'log' | 'weights'>(null);

  const run = async (kind: 'backup' | 'log' | 'weights') => {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === 'backup') await exportBackup();
      else await exportCsv(kind);
    } catch (err) {
      console.error(err);
    } finally {
      setBusy(null);
    }
  };

  const storageText = STORAGE_TEXT[storage];

  return (
    <section class="card settings-card" aria-labelledby="settings-backup">
      <h2 id="settings-backup" class="settings-title">
        Backup
      </h2>
      <p class="settings-text">
        Your data lives only on this phone. Export a backup to Files every week or two, and use it
        to restore on this or a new phone.
      </p>
      <p class="backup-last">
        Last backup: <strong>{lastBackupText(lastBackupAt, today)}</strong>
      </p>
      <div class="settings-stack">
        <button
          type="button"
          class="btn btn-primary btn-block"
          disabled={busy !== null}
          onClick={() => void run('backup')}
        >
          Export backup
        </button>
        <RestoreBackup />
      </div>

      <h3 class="settings-subtitle">For spreadsheets (CSV)</h3>
      <div class="settings-row-buttons">
        <button
          type="button"
          class="btn btn-secondary"
          disabled={busy !== null}
          onClick={() => void run('log')}
        >
          Food log
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          disabled={busy !== null}
          onClick={() => void run('weights')}
        >
          Weigh-ins
        </button>
      </div>
      {storageText && <p class="settings-note">{storageText}</p>}
    </section>
  );
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
}

function InstallHelp() {
  const installed = isStandalone();
  return (
    <details class="card settings-card settings-details" open={!installed}>
      <summary class="settings-summary">
        <span class="settings-title">Install on iPhone</span>
      </summary>
      {installed ? (
        <p class="settings-text">Kalo is open from your Home Screen. You’re all set.</p>
      ) : (
        <ol class="install-steps">
          <li>
            Open Kalo in <strong>Safari</strong>.
          </li>
          <li>
            Tap the <strong>Share</strong> button (the square with an arrow).
          </li>
          <li>
            Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
          </li>
          <li>Open Kalo from its new Home Screen icon. It works offline, too.</li>
        </ol>
      )}
      <p class="settings-note install-note">
        iPhone keeps a Home Screen app’s data separate from Safari tabs. Use Kalo only from its Home
        Screen icon, and back up regularly.
      </p>
    </details>
  );
}

/** Taps on the version line that reveal the mascot preview, and the time allowed between them. */
export const SECRET_TAPS = 5;
const SECRET_GAP_MS = 1500;

function About({ onSecret }: { onSecret: () => void }) {
  const { updateAvailable } = usePwaState();
  const built = Date.parse(__BUILD_TIME__);
  const taps = useRef({ count: 0, last: 0 });
  const tapVersion = () => {
    const now = Date.now();
    const t = taps.current;
    t.count = now - t.last < SECRET_GAP_MS ? t.count + 1 : 1;
    t.last = now;
    if (t.count >= SECRET_TAPS) {
      t.count = 0;
      onSecret();
    }
  };
  return (
    <section class="card settings-card" aria-labelledby="settings-about">
      <h2 id="settings-about" class="settings-title">
        About
      </h2>
      <p class="about-name">Kalo</p>
      {/* Tapping the version 5 times opens the hidden mascot preview. */}
      <p class="settings-text" onClick={tapVersion}>
        Version {APP_VERSION}
        {Number.isNaN(built) ? '' : ` · built ${formatFullDate(toDateKey(new Date(built)))}`}
      </p>
      <p class="settings-text">
        A private calorie and weight tracker. No account, no ads, no tracking. Everything stays on
        this phone.
      </p>
      {updateAvailable && (
        <div class="settings-update">
          <p class="settings-text">A new version is ready.</p>
          <button type="button" class="btn btn-secondary" onClick={() => void applyUpdate()}>
            Reload
          </button>
        </div>
      )}
    </section>
  );
}

const CONFIRM_WORD = 'delete';

function DeleteAllData() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim().toLowerCase() === CONFIRM_WORD;

  const close = () => {
    setOpen(false);
    setTyped('');
    setError(null);
  };

  const wipe = async () => {
    if (!confirmed || busy) return;
    setBusy(true);
    try {
      await clearAllData();
      replaceRoute('today');
      close();
    } catch (err) {
      console.error(err);
      setError('That didn’t work, so nothing was deleted. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="settings-danger">
      <button type="button" class="btn btn-quiet btn-muted" onClick={() => setOpen(true)}>
        Delete all data…
      </button>
      <BottomSheet open={open} onClose={close} title="Delete all data">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void wipe();
          }}
        >
          <p class="delete-note">
            This removes every food, recipe, log entry, weigh-in and setting from this phone. It
            can’t be undone. Export a backup first if you might want them back.
          </p>
          <TextField
            label={`Type “${CONFIRM_WORD}” to confirm`}
            value={typed}
            onValue={setTyped}
            maxLength={20}
          />
          <div class="form-actions-split">
            <button type="button" class="btn btn-secondary" onClick={close}>
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" disabled={!confirmed || busy}>
              Delete everything
            </button>
          </div>
          {error && (
            <p class="form-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </BottomSheet>
    </div>
  );
}
