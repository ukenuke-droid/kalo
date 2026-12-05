// Edit a logged entry: name, servings, calories per serving, meal. Delete hands the entry back to
// the screen, which removes it and offers Undo (no confirm dialog: fewer taps).
import { useState } from 'preact/hooks';
import { BottomSheet } from '../components/BottomSheet';
import { NumberField } from '../components/NumberField';
import { SegmentedControl } from '../components/SegmentedControl';
import { TextField } from '../components/TextField';
import { QUICK_ADD_NAME, type LogEntry, type Meal } from '../db/model';
import { updateLogEntry, type LogEntryPatch } from '../db/repo';
import { entryCalories, formatCalories } from '../lib/calories';
import { MEAL_OPTIONS } from '../lib/meals';
import { checkCalories, checkQuantity, entryTotalError } from '../lib/validation';

interface EditEntrySheetProps {
  /** null = closed. */
  entry: LogEntry | null;
  showMeals: boolean;
  onClose: () => void;
  onDelete: (entry: LogEntry) => void;
}

export function EditEntrySheet({ entry, showMeals, onClose, onDelete }: EditEntrySheetProps) {
  return (
    <BottomSheet open={entry !== null} onClose={onClose} title="Edit entry">
      {entry && (
        <EditEntryForm
          key={entry.id}
          entry={entry}
          showMeals={showMeals}
          onDone={onClose}
          onDelete={onDelete}
        />
      )}
    </BottomSheet>
  );
}

/** Up to 3 decimals for the text field; the exact stored value is kept unless the field changes. */
function editable(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

interface EditEntryFormProps {
  entry: LogEntry;
  showMeals: boolean;
  onDone: () => void;
  onDelete: (entry: LogEntry) => void;
}

function EditEntryForm({ entry, showMeals, onDone, onDelete }: EditEntryFormProps) {
  const initialQuantity = editable(entry.quantity);
  const initialCalories = editable(entry.caloriesPerUnit);
  const [name, setName] = useState(entry.name);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [calories, setCalories] = useState(initialCalories);
  const [meal, setMeal] = useState<Meal | undefined>(entry.meal);
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [caloriesError, setCaloriesError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Unchanged fields keep their exact stored value (e.g. 1/3 of a serving).
  const quantityResult =
    quantity === initialQuantity
      ? ({ ok: true, value: entry.quantity } as const)
      : checkQuantity(quantity);
  const caloriesResult =
    calories === initialCalories
      ? ({ ok: true, value: entry.caloriesPerUnit } as const)
      : checkCalories(calories);
  const total =
    quantityResult.ok && caloriesResult.ok
      ? entryCalories({ caloriesPerUnit: caloriesResult.value, quantity: quantityResult.value })
      : null;

  const submit = async (e: Event) => {
    e.preventDefault();
    if (saving) return;
    setQuantityError(quantityResult.ok ? null : quantityResult.error);
    setCaloriesError(caloriesResult.ok ? null : caloriesResult.error);
    if (!quantityResult.ok || !caloriesResult.ok) return;
    const tooMuch = entryTotalError(caloriesResult.value, quantityResult.value);
    if (tooMuch) {
      setCaloriesError(tooMuch);
      return;
    }
    const patch: LogEntryPatch = {
      name,
      quantity: quantityResult.value,
      caloriesPerUnit: caloriesResult.value,
    };
    if (showMeals) patch.meal = meal;
    setSaving(true);
    try {
      await updateLogEntry(entry.id, patch);
      onDone();
    } catch (err) {
      console.error(err);
      setSaveError('That didn’t save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <form class="sheet-form" noValidate onSubmit={submit}>
      <TextField label="Name" placeholder={QUICK_ADD_NAME} value={name} onValue={setName} />
      <div class="field-row">
        <NumberField
          label="Servings"
          inputMode="decimal"
          value={quantity}
          onValue={(value) => {
            setQuantity(value);
            setQuantityError(null);
          }}
          error={quantityError}
        />
        <NumberField
          label="Calories per serving"
          suffix="cal"
          value={calories}
          onValue={(value) => {
            setCalories(value);
            setCaloriesError(null);
          }}
          error={caloriesError}
        />
      </div>
      {showMeals && (
        <SegmentedControl label="Meal" options={MEAL_OPTIONS} value={meal} onChange={setMeal} />
      )}
      <p class="entry-total">
        <span>Total</span>
        <span>
          <strong>{total === null ? '—' : formatCalories(total)}</strong> cal
        </span>
      </p>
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
