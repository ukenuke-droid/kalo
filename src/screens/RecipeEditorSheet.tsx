// Foods tab → Recipes: create or edit a recipe (PROJECT.md §5.3).
//
// Main panel: name, servings the batch makes, serving label, the ingredient list, live totals
// (whole batch + per serving), notes, favorite. Then Save, "Log a serving", Duplicate and
// Archive / Restore. Ingredients come from saved foods (a search picker) or are typed in by name
// and calories; each has a quantity. An ingredient from a saved food copies the food's name and
// calories when it's added, so later edits to that food don't change the recipe.
//
// "Log a serving" and "Duplicate" save pending changes first, so they always act on what's on
// screen. Logging snapshots the recipe into the entry, so editing it later never changes the log.
import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BottomSheet, primeKeyboard } from '../components/BottomSheet';
import { Checkbox } from '../components/Checkbox';
import { PlusIcon, SearchIcon } from '../components/icons';
import { NumberField } from '../components/NumberField';
import { SearchField } from '../components/SearchField';
import { SubPanel } from '../components/SubPanel';
import { TextField } from '../components/TextField';
import { showToast } from '../components/Toast';
import type { Meal, Recipe, RecipeIngredient } from '../db/model';
import {
  createRecipe,
  duplicateRecipe,
  foodToLoggable,
  logRecipe,
  undoLog,
  updateRecipe,
  useFoods,
  type RecipeInput,
} from '../db/repo';
import {
  formatCalories,
  formatQuantity,
  ingredientCalories,
  recipePerServing,
  recipeTotal,
} from '../lib/calories';
import { formatDayLabel, todayKey, type DateKey } from '../lib/dates';
import { searchLoggables, type Loggable } from '../lib/foodPicker';
import {
  checkBatchServings,
  checkCalories,
  checkIngredientName,
  checkIngredientQuantity,
  checkRecipeName,
  NOTES_MAX,
  parseNumber,
  perServingError,
  SERVING_LABEL_MAX,
} from '../lib/validation';

/** What the editor is showing: a new recipe (optionally named) or an existing one. */
export type RecipeEditorTarget =
  { kind: 'new'; id: number; name?: string } | { kind: 'edit'; recipe: Recipe };

interface RecipeEditorSheetProps {
  /** null = closed. */
  target: RecipeEditorTarget | null;
  /** Day "Log a serving" logs to. */
  logDate: DateKey;
  /** Meal for "Log a serving" (only when meals are on). */
  meal?: Meal;
  onClose: () => void;
  onArchive: (recipe: Recipe) => void;
  onRestore: (recipe: Recipe) => void;
  /** A copy was made: show it in the editor. */
  onDuplicated: (copy: Recipe) => void;
}

export function RecipeEditorSheet({
  target,
  logDate,
  meal,
  onClose,
  onArchive,
  onRestore,
  onDuplicated,
}: RecipeEditorSheetProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const title = target?.kind === 'edit' ? 'Edit recipe' : 'New recipe';
  // A new recipe opens with the keyboard on the name; editing doesn't pop the keyboard up.
  const focus = target?.kind === 'new' ? nameRef : undefined;
  return (
    <BottomSheet
      open={target !== null}
      onClose={onClose}
      title={title}
      initialFocus={focus}
      class="sheet--tall"
    >
      {target && (
        <RecipeEditor
          key={target.kind === 'edit' ? target.recipe.id : `new-${target.id}`}
          recipe={target.kind === 'edit' ? target.recipe : undefined}
          initialName={target.kind === 'new' ? target.name : undefined}
          nameRef={nameRef}
          logDate={logDate}
          meal={meal}
          onClose={onClose}
          onArchive={onArchive}
          onRestore={onRestore}
          onDuplicated={onDuplicated}
        />
      )}
    </BottomSheet>
  );
}

// ---- the editor ----

/** An ingredient in the form, with a key that stays put while the list changes. */
interface DraftIngredient extends RecipeIngredient {
  key: number;
}

/** Fields of the ingredient panel (raw text, validated on submit). */
interface IngredientDraft {
  /** The ingredient being edited; absent when adding a new one. */
  key?: number;
  foodId?: string;
  /** Serving label of the food it came from, for the hint. */
  servingLabel?: string;
  name: string;
  calories: string;
  quantity: string;
  /** Which field takes focus when the panel opens. */
  focus?: 'name' | 'calories' | 'quantity';
}

type Panel = { kind: 'main' } | { kind: 'pick' } | { kind: 'ingredient'; draft: IngredientDraft };

/** Up to 3 decimals for a text field. */
function editable(n: number | undefined): string {
  return n === undefined ? '' : String(Math.round(n * 1000) / 1000);
}

interface RecipeEditorProps {
  recipe?: Recipe;
  initialName?: string;
  nameRef: RefObject<HTMLInputElement | null>;
  logDate: DateKey;
  meal?: Meal;
  onClose: () => void;
  onArchive: (recipe: Recipe) => void;
  onRestore: (recipe: Recipe) => void;
  onDuplicated: (copy: Recipe) => void;
}

function RecipeEditor({
  recipe,
  initialName,
  nameRef,
  logDate,
  meal,
  onClose,
  onArchive,
  onRestore,
  onDuplicated,
}: RecipeEditorProps) {
  const nextKey = useRef(0);
  const withKey = (i: RecipeIngredient): DraftIngredient => ({ ...i, key: nextKey.current++ });

  const initialServings = editable(recipe?.servings ?? 1);
  const [name, setName] = useState(recipe?.name ?? initialName ?? '');
  const [servings, setServings] = useState(initialServings);
  const [servingLabel, setServingLabel] = useState(recipe?.servingLabel ?? '');
  const [notes, setNotes] = useState(recipe?.notes ?? '');
  const [favorite, setFavorite] = useState(recipe?.favorite ?? false);
  const [ingredients, setIngredients] = useState<DraftIngredient[]>(() =>
    (recipe?.ingredients ?? []).map(withKey),
  );
  const [panel, setPanel] = useState<Panel>({ kind: 'main' });
  const [nameError, setNameError] = useState<string | null>(null);
  const [servingsError, setServingsError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const busy = useRef(false);
  /** The stored recipe once it exists (a new one gets saved by Log / Save). */
  const saved = useRef<Recipe | undefined>(recipe);
  const ingredientsRef = useRef<HTMLHeadingElement>(null);
  const backToIngredients = useRef(false);

  // A fresh editor (e.g. the copy after Duplicate) starts at the top, with the name in view.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const sheet = formRef.current?.closest('.sheet');
    if (sheet) sheet.scrollTop = 0;
  }, []);

  // Coming back from an ingredient panel: bring the ingredient list into view.
  useEffect(() => {
    if (panel.kind !== 'main' || !backToIngredients.current) return;
    backToIngredients.current = false;
    ingredientsRef.current?.focus({ preventScroll: true });
    ingredientsRef.current?.scrollIntoView?.({ block: 'start' });
  }, [panel]);

  // Live totals (servings may be mid-edit; show "—" per serving until it's a number > 0).
  const parsedServings =
    servings === initialServings && recipe ? recipe.servings : parseNumber(servings);
  const batch = recipeTotal(ingredients);
  const perServing = parsedServings !== null && parsedServings > 0 ? batch / parsedServings : null;

  /** Check the form; returns the input to save, or null (with inline errors shown). */
  const validate = (): RecipeInput | null => {
    const nameResult = checkRecipeName(name);
    // An untouched field keeps its exact stored value.
    const servingsResult =
      recipe && servings === initialServings
        ? ({ ok: true, value: recipe.servings } as const)
        : checkBatchServings(servings);
    setNameError(nameResult.ok ? null : nameResult.error);
    setServingsError(servingsResult.ok ? null : servingsResult.error);
    if (!nameResult.ok || !servingsResult.ok) {
      setFormError(null);
      return null;
    }
    const tooMuch = perServingError(recipePerServing(ingredients, servingsResult.value));
    setFormError(tooMuch);
    if (tooMuch) return null;
    return {
      name: nameResult.value,
      servings: servingsResult.value,
      servingLabel,
      notes,
      favorite,
      ingredients: ingredients.map(({ foodId, name: n, calories, quantity }) =>
        foodId ? { foodId, name: n, calories, quantity } : { name: n, calories, quantity },
      ),
    };
  };

  /** Validate, then save (create or update). Returns the stored recipe, or null. */
  const persist = async (): Promise<Recipe | null> => {
    const input = validate();
    if (!input) return null;
    const current = saved.current;
    saved.current = current ? await updateRecipe(current.id, input) : await createRecipe(input);
    return saved.current;
  };

  /** Run one action at a time; a failed save shows a friendly message. */
  const once = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await action();
    } catch (err) {
      console.error(err);
      setFormError('That didn’t save. Please try again.');
    } finally {
      busy.current = false;
    }
  };

  const save = (e: Event) => {
    e.preventDefault();
    void once(async () => {
      if (await persist()) onClose();
    });
  };

  const logServing = () =>
    once(async () => {
      if (ingredients.length === 0) {
        validate();
        setFormError('Add an ingredient before logging a serving.');
        return;
      }
      const stored = await persist();
      if (!stored) return;
      const result = await logRecipe(stored.id, { date: logDate, meal });
      onClose();
      const where = logDate === todayKey() ? '' : ` to ${formatDayLabel(logDate)}`;
      showToast({
        message: `Added ${stored.name}${where}`,
        actions: [{ label: 'Undo', onClick: () => void undoLog(result) }],
      });
    });

  const duplicate = () =>
    once(async () => {
      const stored = await persist();
      if (!stored) return;
      const copy = await duplicateRecipe(stored.id);
      onDuplicated(copy);
      showToast({ message: `Made a copy: ${copy.name}` });
    });

  // ---- ingredient panels ----

  const openPicker = () => {
    primeKeyboard('text');
    setPanel({ kind: 'pick' });
  };

  const openAdHoc = (prefill = '') => {
    primeKeyboard(prefill ? 'numeric' : 'text');
    setPanel({
      kind: 'ingredient',
      draft: { name: prefill, calories: '', quantity: '1', focus: prefill ? 'calories' : 'name' },
    });
  };

  const pickFood = (food: Loggable) => {
    primeKeyboard('numeric');
    const draft: IngredientDraft = {
      foodId: food.id,
      name: food.name,
      calories: editable(food.calories),
      quantity: '1',
      focus: 'quantity',
    };
    if (food.servingLabel) draft.servingLabel = food.servingLabel;
    setPanel({ kind: 'ingredient', draft });
  };

  const editIngredient = (i: DraftIngredient) =>
    setPanel({
      kind: 'ingredient',
      draft: {
        key: i.key,
        foodId: i.foodId,
        name: i.name,
        calories: editable(i.calories),
        quantity: editable(i.quantity),
      },
    });

  const backToMain = () => {
    backToIngredients.current = true;
    setPanel({ kind: 'main' });
  };

  const putIngredient = (key: number | undefined, value: RecipeIngredient) => {
    setFormError(null);
    setIngredients((list) =>
      key === undefined
        ? [...list, withKey(value)]
        : list.map((i) => (i.key === key ? { ...value, key } : i)),
    );
    backToMain();
  };

  const removeIngredient = (key: number) => {
    setFormError(null);
    setIngredients((list) => list.filter((i) => i.key !== key));
    backToMain();
  };

  if (panel.kind === 'pick') {
    return (
      <FoodPickerPanel
        onBack={backToMain}
        onPick={pickFood}
        onAdHoc={(prefill) => openAdHoc(prefill)}
      />
    );
  }

  if (panel.kind === 'ingredient') {
    const original =
      panel.draft.key === undefined
        ? undefined
        : ingredients.find((i) => i.key === panel.draft.key);
    return (
      <IngredientPanel
        draft={panel.draft}
        original={original}
        onBack={backToMain}
        onSave={(value) => putIngredient(panel.draft.key, value)}
        onRemove={
          panel.draft.key === undefined ? undefined : () => removeIngredient(panel.draft.key!)
        }
      />
    );
  }

  const archived = recipe?.archived ?? false;

  return (
    <form ref={formRef} class="sheet-form recipe-form" noValidate onSubmit={save}>
      <TextField
        label="Name"
        placeholder="Turkey chili"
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
          label="Servings it makes"
          inputMode="decimal"
          placeholder="4"
          value={servings}
          onValue={(value) => {
            setServings(value);
            setServingsError(null);
            setFormError(null);
          }}
          error={servingsError}
        />
        <TextField
          label="Serving (optional)"
          placeholder="1 bowl"
          maxLength={SERVING_LABEL_MAX}
          value={servingLabel}
          onValue={setServingLabel}
        />
      </div>

      <section class="recipe-ingredients" aria-labelledby="recipe-ingredients-title">
        <h3
          id="recipe-ingredients-title"
          ref={ingredientsRef}
          tabIndex={-1}
          class="entry-group-title pick-title"
        >
          Ingredients
        </h3>
        {ingredients.length === 0 ? (
          <p class="pick-hint recipe-empty">
            No ingredients yet. Add them from your foods, or type one in.
          </p>
        ) : (
          <ul class="entry-list ingredient-list">
            {ingredients.map((i) => (
              <li key={i.key}>
                <button type="button" class="entry-row" onClick={() => editIngredient(i)}>
                  <span class="entry-name">{i.name}</span>
                  <span class="entry-detail">
                    {formatQuantity(i.quantity)} × {formatCalories(i.calories)} cal
                  </span>
                  <span class="entry-cal">
                    {formatCalories(ingredientCalories(i))} <small>cal</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div class="ingredient-actions">
          <button type="button" class="btn btn-secondary" onClick={openPicker}>
            <SearchIcon /> From foods
          </button>
          <button type="button" class="btn btn-secondary" onClick={() => openAdHoc()}>
            <PlusIcon /> Other
          </button>
        </div>
      </section>

      <dl class="recipe-totals" aria-live="polite">
        <div class="recipe-total">
          <dt>Whole batch</dt>
          <dd>
            {formatCalories(batch)} <small>cal</small>
          </dd>
        </div>
        <div class="recipe-total recipe-total-main">
          <dt>Per serving{servingLabel.trim() ? ` (${servingLabel.trim()})` : ''}</dt>
          <dd>
            {perServing === null ? '—' : formatCalories(perServing)} <small>cal</small>
          </dd>
        </div>
      </dl>

      <NotesField value={notes} onValue={setNotes} />
      <Checkbox label="Favorite" checked={favorite} onChange={setFavorite} />

      {formError && <p class="form-error">{formError}</p>}
      <div class="form-actions-split recipe-actions">
        <button type="button" class="btn btn-secondary" onClick={() => void logServing()}>
          Log a serving
        </button>
        <button type="submit" class="btn btn-primary">
          Save
        </button>
      </div>
      {recipe && (
        <div class="recipe-more">
          <button type="button" class="btn btn-quiet" onClick={() => void duplicate()}>
            Duplicate
          </button>
          {archived ? (
            <button type="button" class="btn btn-quiet" onClick={() => onRestore(recipe)}>
              Restore
            </button>
          ) : (
            <button type="button" class="btn btn-quiet" onClick={() => onArchive(recipe)}>
              Archive
            </button>
          )}
        </div>
      )}
      <p class="sheet-note">
        {recipe
          ? 'Changes apply from now on. Servings you already logged keep their calories.'
          : `“Log a serving” saves the recipe and adds one serving to ${formatDayLabel(logDate)}.`}
      </p>
    </form>
  );
}

function NotesField({ value, onValue }: { value: string; onValue: (value: string) => void }) {
  return (
    <div class="field">
      <label class="field-label" for="recipe-notes">
        Notes (optional)
      </label>
      <div class="field-control field-control-area">
        <textarea
          id="recipe-notes"
          class="field-input field-textarea"
          rows={3}
          maxLength={NOTES_MAX}
          placeholder="Cook 20 min, freezes well…"
          value={value}
          onInput={(e) => onValue(e.currentTarget.value)}
        />
      </div>
    </div>
  );
}

// ---- panel: pick a saved food ----

function FoodPickerPanel({
  onBack,
  onPick,
  onAdHoc,
}: {
  onBack: () => void;
  onPick: (food: Loggable) => void;
  onAdHoc: (name: string) => void;
}) {
  const foods = useFoods();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => searchRef.current?.focus({ preventScroll: true }), []);
  const q = query.trim();
  const items = foods ? searchLoggables(foods.map(foodToLoggable), q) : [];

  return (
    <SubPanel title="Add from your foods" onBack={onBack}>
      <SearchField
        label="Search foods"
        placeholder="Search foods"
        value={query}
        onValue={setQuery}
        inputRef={searchRef}
        onSubmit={() => searchRef.current?.blur()}
      />
      {foods && foods.length === 0 && (
        <section class="pick-empty">
          <p class="pick-empty-title">No saved foods yet.</p>
          <button type="button" class="btn btn-primary btn-block" onClick={() => onAdHoc('')}>
            Type an ingredient in
          </button>
        </section>
      )}
      {foods && foods.length > 0 && q && items.length === 0 && (
        <section class="pick-empty">
          <p class="pick-empty-title">No foods match “{q}”</p>
          <button type="button" class="btn btn-primary btn-block" onClick={() => onAdHoc(q)}>
            Add “{q}” as an ingredient
          </button>
        </section>
      )}
      {items.length > 0 && (
        <ul class="entry-list ingredient-picker" aria-label="Foods">
          {items.map((food) => (
            <li key={food.id}>
              <button type="button" class="entry-row" onClick={() => onPick(food)}>
                <span class="entry-name">{food.name}</span>
                <span class="entry-detail">{food.servingLabel ?? '1 serving'}</span>
                <span class="entry-cal">
                  {formatCalories(food.calories)} <small>cal</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SubPanel>
  );
}

// ---- panel: add / edit one ingredient ----

function IngredientPanel({
  draft,
  original,
  onBack,
  onSave,
  onRemove,
}: {
  draft: IngredientDraft;
  /** The stored ingredient when editing (untouched number fields keep their exact value). */
  original?: RecipeIngredient;
  onBack: () => void;
  onSave: (value: RecipeIngredient) => void;
  onRemove?: () => void;
}) {
  const [name, setName] = useState(draft.name);
  const [calories, setCalories] = useState(draft.calories);
  const [quantity, setQuantity] = useState(draft.quantity);
  const [nameError, setNameError] = useState<string | null>(null);
  const [caloriesError, setCaloriesError] = useState<string | null>(null);
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const caloriesRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const target = { name: nameRef, calories: caloriesRef, quantity: quantityRef }[
      draft.focus ?? 'name'
    ];
    if (draft.focus) target.current?.focus({ preventScroll: true });
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const calValue =
    original && calories === draft.calories ? original.calories : parseNumber(calories);
  const qtyValue =
    original && quantity === draft.quantity ? original.quantity : parseNumber(quantity);
  const lineTotal =
    calValue !== null && qtyValue !== null && qtyValue > 0 ? calValue * qtyValue : null;

  const submit = (e: Event) => {
    e.preventDefault();
    const nameResult = checkIngredientName(name);
    const calResult =
      original && calories === draft.calories
        ? ({ ok: true, value: original.calories } as const)
        : checkCalories(calories);
    const qtyResult =
      original && quantity === draft.quantity
        ? ({ ok: true, value: original.quantity } as const)
        : checkIngredientQuantity(quantity);
    setNameError(nameResult.ok ? null : nameResult.error);
    setCaloriesError(calResult.ok ? null : calResult.error);
    setQuantityError(qtyResult.ok ? null : qtyResult.error);
    if (!nameResult.ok || !calResult.ok || !qtyResult.ok) return;
    const value: RecipeIngredient = {
      name: nameResult.value,
      calories: calResult.value,
      quantity: qtyResult.value,
    };
    if (draft.foodId) value.foodId = draft.foodId;
    onSave(value);
  };

  const editing = draft.key !== undefined;
  const fromFood = draft.foodId !== undefined;
  const per = draft.servingLabel ? ` per ${draft.servingLabel}` : ' per serving';

  return (
    <SubPanel title={editing ? 'Edit ingredient' : 'Add ingredient'} onBack={onBack}>
      {fromFood && (
        <p class="adjust-meta">
          From your foods. Its calories are copied in now, so later edits to the food don’t change
          this recipe.
        </p>
      )}
      <form class="sheet-form" noValidate onSubmit={submit}>
        <TextField
          label="Ingredient"
          placeholder="Olive oil"
          value={name}
          onValue={(value) => {
            setName(value);
            setNameError(null);
          }}
          error={nameError}
          inputRef={nameRef}
        />
        <div class="field-row field-row-even">
          <NumberField
            label="Quantity"
            inputMode="decimal"
            placeholder="1"
            value={quantity}
            onValue={(value) => {
              setQuantity(value);
              setQuantityError(null);
            }}
            error={quantityError}
            inputRef={quantityRef}
          />
          <NumberField
            label={`Calories${fromFood ? per : ' each'}`}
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
        </div>
        <p class="entry-total">
          <span>Adds</span>
          <span>
            <strong>{lineTotal === null ? '—' : formatCalories(lineTotal)}</strong> cal
          </span>
        </p>
        <div class={onRemove ? 'form-actions-split' : 'form-actions'}>
          {onRemove && (
            <button type="button" class="btn btn-secondary" onClick={onRemove}>
              Remove
            </button>
          )}
          <button type="submit" class="btn btn-primary">
            {editing ? 'Done' : 'Add ingredient'}
          </button>
        </div>
      </form>
    </SubPanel>
  );
}
