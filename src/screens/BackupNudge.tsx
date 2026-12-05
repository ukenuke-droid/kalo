// Today's backup reminder (PROJECT.md §6): shown when there's data and the last backup is more
// than 14 days old (or never). "Back up now" exports in one tap; × hides it for 7 days.
import { useState } from 'preact/hooks';
import { CloseIcon } from '../components/icons';
import { snoozeBackupNudge, useDataSummary } from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import { daysSinceBackup, hasAnyData, shouldNudgeBackup, snoozeUntil } from '../lib/backup';
import type { DateKey } from '../lib/dates';
import { exportBackup } from './backupActions';

export function BackupNudge({ today }: { today: DateKey }) {
  const settings = useAppSettings();
  const summary = useDataSummary();
  const [busy, setBusy] = useState(false);

  if (!summary) return null;
  if (!shouldNudgeBackup({ hasData: hasAnyData(summary), settings, today })) return null;

  const days = daysSinceBackup(settings.lastBackupAt, today);
  const text =
    days === null
      ? 'Your Kalo data is only on this phone. Save a backup to Files so it’s safe.'
      : `Your last backup was ${days} days ago. Save a fresh one to Files.`;

  return (
    <aside class="nudge" aria-label="Backup reminder">
      <div class="nudge-body">
        <p class="nudge-title">Time for a backup</p>
        <p class="nudge-text">{text}</p>
        <button
          type="button"
          class="btn btn-primary nudge-action"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await exportBackup();
            } catch (err) {
              console.error(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          Back up now
        </button>
      </div>
      <button
        type="button"
        class="icon-btn nudge-close"
        aria-label="Remind me later"
        onClick={() => void snoozeBackupNudge(snoozeUntil(today))}
      >
        <CloseIcon />
      </button>
    </aside>
  );
}
