// Restore from a backup file: pick a .json file (iOS opens Files) → check it → preview what's in
// it → Merge or Replace all. Used in Settings and on the first-run screen (new phone).
import { useRef, useState } from 'preact/hooks';
import { BottomSheet } from '../components/BottomSheet';
import { showToast } from '../components/Toast';
import { importBackup, useDataSummary, type ImportMode } from '../db/repo';
import {
  describeMerge,
  describeSummary,
  hasAnyData,
  parseBackup,
  summarizeData,
  type BackupFile,
} from '../lib/backup';
import { formatFullDate, toDateKey } from '../lib/dates';
import { readFileText } from '../lib/fileShare';

interface RestoreBackupProps {
  /** Button look: 'secondary' in Settings, 'quiet' on the first-run screen. */
  variant?: 'secondary' | 'quiet';
  label?: string;
  /** Called after a successful restore. */
  onRestored?: () => void;
}

export function RestoreBackup({
  variant = 'secondary',
  label = 'Restore from backup',
  onRestored,
}: RestoreBackupProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ file: BackupFile; n: number } | null>(null);
  const picks = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const onPick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const picked = input.files?.[0];
    // Clear it so picking the same file again still fires a change.
    input.value = '';
    if (!picked) return;
    setError(null);
    setReading(true);
    try {
      const result = parseBackup(await readFileText(picked));
      if (result.ok) setPending({ file: result.file, n: ++picks.current });
      else setError(result.error);
    } catch (err) {
      console.error(err);
      setError('That file couldn’t be read. Try choosing it again.');
    } finally {
      setReading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        class={`btn btn-${variant} btn-block`}
        disabled={reading}
        onClick={() => inputRef.current?.click()}
      >
        {label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        class="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void onPick(e)}
      />
      {error && (
        <p class="form-error restore-error" role="alert">
          {error}
        </p>
      )}
      <BottomSheet open={pending !== null} onClose={() => setPending(null)} title="Restore backup">
        {pending && (
          <RestoreChoices
            key={pending.n}
            file={pending.file}
            onDone={() => {
              setPending(null);
              onRestored?.();
            }}
          />
        )}
      </BottomSheet>
    </>
  );
}

interface RestoreChoicesProps {
  file: BackupFile;
  onDone: () => void;
}

/** The sheet's content for one picked file (keyed, so each file starts fresh). */
function RestoreChoices({ file, onDone }: RestoreChoicesProps) {
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useDataSummary();

  const run = async (mode: ImportMode) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await importBackup(file, mode);
      showToast({
        message:
          mode === 'replace'
            ? 'Backup restored'
            : describeMerge(result.stats ?? { added: 0, updated: 0 }),
      });
      onDone();
    } catch (err) {
      console.error(err);
      setError('The restore didn’t go through, so nothing was changed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const summary = summarizeData(file.data);
  // Until the counts load, assume there is data (so Replace always asks first).
  const phoneHasData = current ? hasAnyData(current) : true;

  return (
    <div class="restore">
      <p class="restore-summary">{describeSummary(summary)}</p>
      <p class="restore-meta">Exported {formatFullDate(toDateKey(new Date(file.exportedAt)))}.</p>

      {!confirmReplace ? (
        <>
          {phoneHasData && (
            <div class="restore-option">
              <button
                type="button"
                class="btn btn-primary btn-block"
                disabled={busy}
                onClick={() => void run('merge')}
              >
                Merge with this phone
              </button>
              <p class="restore-help">
                Adds what’s missing here. When both have the same item, the more recent edit is
                kept. Your goals stay as they are.
              </p>
            </div>
          )}
          <div class="restore-option">
            <button
              type="button"
              class={`btn ${phoneHasData ? 'btn-secondary' : 'btn-primary'} btn-block`}
              disabled={busy}
              onClick={() => (phoneHasData ? setConfirmReplace(true) : void run('replace'))}
            >
              {phoneHasData ? 'Replace all' : 'Restore'}
            </button>
            <p class="restore-help">
              {phoneHasData
                ? 'Removes everything on this phone and uses the backup instead, goals included.'
                : 'Puts everything from the backup on this phone, goals included.'}
            </p>
          </div>
        </>
      ) : (
        <div class="restore-confirm">
          <p class="restore-confirm-text">
            Replace everything on this phone with this backup? Anything you logged here that isn’t
            in the file will be gone.
          </p>
          <div class="form-actions-split">
            <button
              type="button"
              class="btn btn-secondary"
              disabled={busy}
              onClick={() => setConfirmReplace(false)}
            >
              Back
            </button>
            <button
              type="button"
              class="btn btn-primary"
              disabled={busy}
              onClick={() => void run('replace')}
            >
              Replace all
            </button>
          </div>
        </div>
      )}
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
