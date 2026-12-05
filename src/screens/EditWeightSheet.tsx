// Edit a weigh-in: weight and note (the date stays; log another day from the quick add). Delete
// hands the entry back to the screen, which removes it and offers Undo.
import { useState } from 'preact/hooks';
import { BottomSheet } from '../components/BottomSheet';
import { NumberField } from '../components/NumberField';
import { TextField } from '../components/TextField';
import type { WeightEntry } from '../db/model';
import { updateWeight } from '../db/repo';
import { formatFullDate } from '../lib/dates';
import { checkWeight, WEIGHT_NOTE_MAX } from '../lib/validation';
import { weightInputText } from '../lib/weight';

interface EditWeightSheetProps {
  /** null = closed. */
  entry: WeightEntry | null;
  onClose: () => void;
  onDelete: (entry: WeightEntry) => void;
}

export function EditWeightSheet({ entry, onClose, onDelete }: EditWeightSheetProps) {
  return (
    <BottomSheet open={entry !== null} onClose={onClose} title="Edit weigh-in">
      {entry && (
        <EditWeightForm key={entry.id} entry={entry} onDone={onClose} onDelete={onDelete} />
      )}
    </BottomSheet>
  );
}

function EditWeightForm({
  entry,
  onDone,
  onDelete,
}: {
  entry: WeightEntry;
  onDone: () => void;
  onDelete: (entry: WeightEntry) => void;
}) {
  const [weight, setWeight] = useState(weightInputText(entry.weightLb));
  const [note, setNote] = useState(entry.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (saving) return;
    const result = checkWeight(weight);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaving(true);
    try {
      await updateWeight(entry.id, { weightLb: result.value, note });
      onDone();
    } catch (err) {
      console.error(err);
      setSaveError('That didn’t save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <form class="sheet-form" noValidate onSubmit={submit}>
      <p class="sheet-subtitle">{formatFullDate(entry.date)}</p>
      <NumberField
        label="Weight"
        inputMode="decimal"
        suffix="lb"
        large
        value={weight}
        onValue={(value) => {
          setWeight(value);
          setError(null);
        }}
        error={error}
      />
      <TextField
        label="Note (optional)"
        value={note}
        onValue={setNote}
        maxLength={WEIGHT_NOTE_MAX}
      />
      {saveError && <p class="form-error">{saveError}</p>}
      <div class="form-actions-split">
        <button type="button" class="btn btn-secondary" onClick={() => onDelete(entry)}>
          Delete
        </button>
        <button type="submit" class="btn btn-primary" disabled={saving}>
          Save
        </button>
      </div>
    </form>
  );
}
