// The export buttons (Settings and the Today backup reminder): build the file, hand it to the
// share sheet / download, and record the backup once it went out.
import { showToast } from '../components/Toast';
import { exportAllData, markBackedUp } from '../db/repo';
import {
  backupFileName,
  buildBackup,
  csvFileName,
  logEntriesCsv,
  serializeBackup,
  weightsCsv,
} from '../lib/backup';
import { shareOrDownload, type OutFile, type SaveOutcome } from '../lib/fileShare';

export const APP_VERSION = __APP_VERSION__;

/**
 * Share or download `out`. If Safari refused the share sheet because the tap was too long ago
 * (building the file takes a moment), a toast offers a fresh tap to share it.
 */
async function deliver(
  out: OutFile,
  done: (outcome: SaveOutcome) => Promise<void> | void,
): Promise<SaveOutcome> {
  const outcome = await shareOrDownload(out);
  if (outcome === 'shared' || outcome === 'downloaded') {
    await done(outcome);
  } else if (outcome === 'needs-tap') {
    showToast({
      message: 'Your file is ready',
      duration: null,
      actions: [
        { label: 'Share', onClick: () => void deliver(out, done) },
        { label: 'Cancel', onClick: () => {} },
      ],
    });
  }
  return outcome;
}

/** Export everything as a JSON backup. Sets "last backup" when the file went out. */
export async function exportBackup(): Promise<SaveOutcome> {
  const now = new Date();
  const exportedAt = now.toISOString();
  const file = buildBackup(await exportAllData(), exportedAt, APP_VERSION);
  const out: OutFile = {
    name: backupFileName(now),
    type: 'application/json',
    text: serializeBackup(file),
  };
  return deliver(out, async (outcome) => {
    await markBackedUp(exportedAt);
    showToast({
      message: outcome === 'shared' ? 'Backup exported' : 'Backup downloaded',
    });
  });
}

/** Export log entries or weigh-ins as CSV for a spreadsheet. */
export async function exportCsv(kind: 'log' | 'weights'): Promise<SaveOutcome> {
  const data = await exportAllData();
  const out: OutFile = {
    name: csvFileName(kind),
    type: 'text/csv',
    text: kind === 'log' ? logEntriesCsv(data.logEntries) : weightsCsv(data.weights),
  };
  return deliver(out, () => {});
}
