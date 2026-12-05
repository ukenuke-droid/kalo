// The food editor's fields (name, calories per serving, serving label, favorite). Used by the
// Foods tab's editor sheet and by the Add sheet's "Create food" panel.
import type { ComponentChildren, Ref } from 'preact';
import { useState } from 'preact/hooks';
import { Checkbox } from '../components/Checkbox';
import { NumberField } from '../components/NumberField';
import { TextField } from '../components/TextField';
import type { FoodInput } from '../db/repo';
import { checkCalories, checkFoodName, SERVING_LABEL_MAX } from '../lib/validation';

interface FoodFormProps {
  initial?: Partial<FoodInput>;
  submitLabel: string;
  /** Save the food. Throwing shows a friendly "didn't save" message. */
  onSubmit: (input: FoodInput) => Promise<void>;
  /** Extra button(s) left of the submit button (e.g. Archive). */
  secondary?: ComponentChildren;
  nameRef?: Ref<HTMLInputElement>;
  caloriesRef?: Ref<HTMLInputElement>;
}

/** Up to 3 decimals for the text field. */
function editable(n: number | undefined): string {
  return n === undefined ? '' : String(Math.round(n * 1000) / 1000);
}

export function FoodForm({
  initial = {},
  submitLabel,
  onSubmit,
  secondary,
  nameRef,
  caloriesRef,
}: FoodFormProps) {
  const initialCalories = editable(initial.calories);
  const [name, setName] = useState(initial.name ?? '');
  const [calories, setCalories] = useState(initialCalories);
  const [servingLabel, setServingLabel] = useState(initial.servingLabel ?? '');
  const [favorite, setFavorite] = useState(initial.favorite ?? false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [caloriesError, setCaloriesError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (saving) return;
    const nameResult = checkFoodName(name);
    // An untouched field keeps its exact stored value.
    const caloriesResult =
      initial.calories !== undefined && calories === initialCalories
        ? ({ ok: true, value: initial.calories } as const)
        : checkCalories(calories);
    setNameError(nameResult.ok ? null : nameResult.error);
    setCaloriesError(caloriesResult.ok ? null : caloriesResult.error);
    if (!nameResult.ok || !caloriesResult.ok) return;
    setSaving(true);
    try {
      await onSubmit({
        name: nameResult.value,
        calories: caloriesResult.value,
        servingLabel,
        favorite,
      });
    } catch (err) {
      console.error(err);
      setSaveError('That didn’t save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <form class="sheet-form" noValidate onSubmit={submit}>
      <TextField
        label="Name"
        placeholder="Greek yogurt"
        value={name}
        onValue={(value) => {
          setName(value);
          setNameError(null);
        }}
        error={nameError}
        inputRef={nameRef}
      />
      <div class="field-row">
        <NumberField
          label="Calories"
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
          label="Serving (optional)"
          placeholder="1 cup"
          maxLength={SERVING_LABEL_MAX}
          value={servingLabel}
          onValue={setServingLabel}
        />
      </div>
      <Checkbox label="Favorite" checked={favorite} onChange={setFavorite} />
      {saveError && <p class="form-error">{saveError}</p>}
      <div class={secondary ? 'form-actions-split' : 'form-actions'}>
        {secondary}
        <button type="submit" class="btn btn-primary" disabled={saving}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
