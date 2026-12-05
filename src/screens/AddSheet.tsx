// The Add sheet. M1 version: quick entry only (calories + optional name, plus meal when meals are
// on). M2 grows this into the full search / favorites / recents sheet (PROJECT.md §5.2) and keeps
// quick entry as one row of it.
import type { RefObject } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { BottomSheet } from '../components/BottomSheet';
import { NumberField } from '../components/NumberField';
import { SegmentedControl } from '../components/SegmentedControl';
import { TextField } from '../components/TextField';
import { QUICK_ADD_NAME, type Meal } from '../db/model';
import { addLogEntry } from '../db/repo';
import { formatDayLabel, type DateKey } from '../lib/dates';
import { MEAL_OPTIONS, mealForTime } from '../lib/meals';
import { checkCalories } from '../lib/validation';

export interface AddSession {
  /** Day the entry goes to, fixed when the sheet opened (even if midnight passes meanwhile). */
  date: DateKey;
  /** Changes on every open, so the form starts empty each time. */
  id: number;
}

interface AddSheetProps {
  /** null = closed. */
  session: AddSession | null;
  showMeals: boolean;
  onClose: () => void;
}

export function AddSheet({ session, showMeals, onClose }: AddSheetProps) {
  const caloriesRef = useRef<HTMLInputElement>(null);
  const title = session ? `Add to ${formatDayLabel(session.date)}` : 'Add';
  return (
    <BottomSheet open={session !== null} onClose={onClose} title={title} initialFocus={caloriesRef}>
      {session && (
        <QuickAddForm
          key={session.id}
          date={session.date}
          showMeals={showMeals}
          caloriesRef={caloriesRef}
          onDone={onClose}
        />
      )}
    </BottomSheet>
  );
}

interface QuickAddFormProps {
  date: DateKey;
  showMeals: boolean;
  caloriesRef: RefObject<HTMLInputElement | null>;
  onDone: () => void;
}

function QuickAddForm({ date, showMeals, caloriesRef, onDone }: QuickAddFormProps) {
  const [calories, setCalories] = useState('');
  const [name, setName] = useState('');
  const [meal, setMeal] = useState<Meal>(() => mealForTime());
  const [caloriesError, setCaloriesError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (saving) return;
    const result = checkCalories(calories);
    if (!result.ok) {
      setCaloriesError(result.error);
      caloriesRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      await addLogEntry({
        date,
        caloriesPerUnit: result.value,
        name,
        meal: showMeals ? meal : undefined,
      });
      onDone();
    } catch (err) {
      console.error(err);
      setSaveError('That didn’t save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <form class="sheet-form" noValidate onSubmit={submit}>
      <NumberField
        label="Calories"
        large
        suffix="cal"
        placeholder="0"
        value={calories}
        onValue={(value) => {
          setCalories(value);
          setCaloriesError(null);
        }}
        error={caloriesError}
        inputRef={caloriesRef}
      />
      <TextField
        label="Name (optional)"
        placeholder={QUICK_ADD_NAME}
        value={name}
        onValue={setName}
      />
      {showMeals && (
        <SegmentedControl label="Meal" options={MEAL_OPTIONS} value={meal} onChange={setMeal} />
      )}
      {saveError && <p class="form-error">{saveError}</p>}
      <button class="btn btn-primary btn-block" type="submit" disabled={saving}>
        Add
      </button>
    </form>
  );
}
