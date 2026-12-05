// Foods tab (PROJECT.md §5.3): the saved-food and recipe libraries, behind a Foods | Recipes
// control. Both lists work the same way: search, favorite star, tap to edit, archive (soft
// delete) with Undo, and an "Archived" list to restore from.
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { primeKeyboard } from '../components/BottomSheet';
import { ChevronDownIcon, FoodsIcon, PlusIcon, StarIcon } from '../components/icons';
import { Screen } from '../components/Screen';
import { SearchField } from '../components/SearchField';
import { SegmentedControl } from '../components/SegmentedControl';
import { showToast } from '../components/Toast';
import type { Food, Recipe } from '../db/model';
import {
  archiveFood,
  archiveRecipe,
  unarchiveFood,
  unarchiveRecipe,
  updateFood,
  updateRecipe,
  useFoods,
  useRecipes,
} from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import { formatCalories, formatQuantity, recipePerServing } from '../lib/calories';
import { matchesSearch } from '../lib/foodPicker';
import { mealForTime } from '../lib/meals';
import { useTodayKey } from '../lib/useToday';
import { FoodEditorSheet, type FoodEditorTarget } from './FoodEditorSheet';
import { RecipeEditorSheet, type RecipeEditorTarget } from './RecipeEditorSheet';

type Library = 'foods' | 'recipes';

const LIBRARY_OPTIONS = [
  { value: 'foods', label: 'Foods' },
  { value: 'recipes', label: 'Recipes' },
] as const;

export function Foods() {
  const [library, setLibrary] = useState<Library>('foods');
  const [editor, setEditor] = useState<FoodEditorTarget | null>(null);
  const [recipeEditor, setRecipeEditor] = useState<RecipeEditorTarget | null>(null);
  const newCount = useRef(0);
  const today = useTodayKey();
  const { showMeals } = useAppSettings();

  const newFood = (name?: string) => {
    primeKeyboard('text'); // inside the tap, so iOS opens the keyboard with the sheet
    newCount.current += 1;
    setEditor({ kind: 'new', id: newCount.current, name });
  };

  const newRecipe = (name?: string) => {
    primeKeyboard('text');
    newCount.current += 1;
    setRecipeEditor({ kind: 'new', id: newCount.current, name });
  };

  const archive = async (food: Food) => {
    setEditor(null);
    await archiveFood(food.id);
    showToast({
      message: `Archived ${food.name}`,
      actions: [{ label: 'Undo', onClick: () => void unarchiveFood(food.id) }],
    });
  };

  const restore = async (food: Food) => {
    setEditor(null);
    await unarchiveFood(food.id);
    showToast({ message: `Restored ${food.name}` });
  };

  const archiveR = async (recipe: Recipe) => {
    setRecipeEditor(null);
    await archiveRecipe(recipe.id);
    showToast({
      message: `Archived ${recipe.name}`,
      actions: [{ label: 'Undo', onClick: () => void unarchiveRecipe(recipe.id) }],
    });
  };

  const restoreR = async (recipe: Recipe) => {
    setRecipeEditor(null);
    await unarchiveRecipe(recipe.id);
    showToast({ message: `Restored ${recipe.name}` });
  };

  const isFoods = library === 'foods';

  return (
    <Screen
      title="Foods"
      actions={
        <button
          type="button"
          class="icon-btn icon-btn-accent"
          aria-label={isFoods ? 'New food' : 'New recipe'}
          onClick={() => (isFoods ? newFood() : newRecipe())}
        >
          <PlusIcon />
        </button>
      }
    >
      <div class="library-switch">
        <SegmentedControl
          label="Library"
          hideLabel
          options={LIBRARY_OPTIONS}
          value={library}
          onChange={setLibrary}
        />
      </div>

      {isFoods ? (
        <FoodLibrary onEdit={(food) => setEditor({ kind: 'edit', food })} onNew={newFood} />
      ) : (
        <RecipeLibrary
          onEdit={(recipe) => setRecipeEditor({ kind: 'edit', recipe })}
          onNew={newRecipe}
        />
      )}

      <FoodEditorSheet
        target={editor}
        onClose={() => setEditor(null)}
        onArchive={(food) => void archive(food)}
        onRestore={(food) => void restore(food)}
      />
      <RecipeEditorSheet
        target={recipeEditor}
        logDate={today}
        meal={showMeals ? mealForTime() : undefined}
        onClose={() => setRecipeEditor(null)}
        onArchive={(recipe) => void archiveR(recipe)}
        onRestore={(recipe) => void restoreR(recipe)}
        onDuplicated={(copy) => setRecipeEditor({ kind: 'edit', recipe: copy })}
      />
    </Screen>
  );
}

function FoodLibrary({
  onEdit,
  onNew,
}: {
  onEdit: (food: Food) => void;
  onNew: (name?: string) => void;
}) {
  const foods = useFoods();
  const archived = useFoods(true);
  if (!foods || !archived) return null;
  return (
    <Library
      noun="food"
      items={foods}
      archived={archived}
      onNew={onNew}
      empty={
        <>
          <h2 class="placeholder-title">No saved foods yet</h2>
          <p class="placeholder-text">
            Save the foods you eat often, then log them from Add in one tap.
          </p>
        </>
      }
      row={(food) => (
        <LibraryRow
          key={food.id}
          name={food.name}
          detail={food.servingLabel}
          calories={food.calories}
          favorite={food.archived ? undefined : food.favorite}
          onEdit={() => onEdit(food)}
          onFavorite={() => void updateFood(food.id, { favorite: !food.favorite })}
        />
      )}
    />
  );
}

function RecipeLibrary({
  onEdit,
  onNew,
}: {
  onEdit: (recipe: Recipe) => void;
  onNew: (name?: string) => void;
}) {
  const recipes = useRecipes();
  const archived = useRecipes(true);
  if (!recipes || !archived) return null;
  return (
    <Library
      noun="recipe"
      items={recipes}
      archived={archived}
      onNew={onNew}
      empty={
        <>
          <h2 class="placeholder-title">No recipes yet</h2>
          <p class="placeholder-text">
            Build a recipe from its ingredients once, then log a serving in one tap.
          </p>
        </>
      }
      row={(recipe) => (
        <LibraryRow
          key={recipe.id}
          name={recipe.name}
          detail={recipeDetail(recipe)}
          calories={recipePerServing(recipe.ingredients, recipe.servings)}
          favorite={recipe.archived ? undefined : recipe.favorite}
          onEdit={() => onEdit(recipe)}
          onFavorite={() => void updateRecipe(recipe.id, { favorite: !recipe.favorite })}
        />
      )}
    />
  );
}

/** "Per 1 bowl · makes 6" / "Per serving · makes 4". */
function recipeDetail(recipe: Recipe): string {
  const per = recipe.servingLabel ? `Per ${recipe.servingLabel}` : 'Per serving';
  return `${per} · makes ${formatQuantity(recipe.servings)}`;
}

interface LibraryItem {
  id: string;
  name: string;
}

interface LibraryProps<T extends LibraryItem> {
  /** "food" / "recipe", for the copy. */
  noun: string;
  items: T[];
  archived: T[];
  onNew: (name?: string) => void;
  /** Title + text of the empty state. */
  empty: ComponentChildren;
  row: (item: T) => ComponentChildren;
}

function Library<T extends LibraryItem>({
  noun,
  items,
  archived,
  onNew,
  empty,
  row,
}: LibraryProps<T>) {
  const [query, setQuery] = useState('');
  const q = query.trim();
  const shown = q ? items.filter((i) => matchesSearch(i.name, q)) : items;
  const shownArchived = q ? archived.filter((i) => matchesSearch(i.name, q)) : archived;
  const plural = `${noun}s`;

  return (
    <>
      {(items.length > 0 || archived.length > 0) && (
        <SearchField
          label={`Search ${plural}`}
          placeholder={`Search ${plural}`}
          value={query}
          onValue={setQuery}
        />
      )}

      {items.length === 0 && !q && (
        <section class="card placeholder">
          <div class="placeholder-icon">
            <FoodsIcon />
          </div>
          {empty}
          <button type="button" class="btn btn-primary" onClick={() => onNew()}>
            <PlusIcon /> New {noun}
          </button>
        </section>
      )}

      {shown.length > 0 && <ul class="entry-list food-list">{shown.map(row)}</ul>}

      {q && shown.length === 0 && (
        <section class="entries-empty">
          <p class="entries-empty-title">
            No {plural} match “{q}”
          </p>
          <button type="button" class="btn btn-quiet" onClick={() => onNew(q)}>
            Create {noun} “{q}”
          </button>
        </section>
      )}

      {shownArchived.length > 0 && (
        <details class="archived" open={q ? true : undefined}>
          <summary class="archived-summary">
            Archived ({shownArchived.length})
            <ChevronDownIcon />
          </summary>
          <p class="archived-note">Archived {plural} stay out of Add. Tap one to restore it.</p>
          <ul class="entry-list food-list" aria-label={`Archived ${plural}`}>
            {shownArchived.map(row)}
          </ul>
        </details>
      )}
    </>
  );
}

interface LibraryRowProps {
  name: string;
  detail?: string;
  calories: number;
  /** undefined = no star (archived items). */
  favorite?: boolean;
  onEdit: () => void;
  onFavorite: () => void;
}

function LibraryRow({ name, detail, calories, favorite, onEdit, onFavorite }: LibraryRowProps) {
  return (
    <li class="food-item">
      <button type="button" class="entry-row" onClick={onEdit}>
        <span class="entry-name">{name}</span>
        {detail && <span class="entry-detail">{detail}</span>}
        <span class="entry-cal">
          {formatCalories(calories)} <small>cal</small>
        </span>
      </button>
      {favorite !== undefined && (
        <button
          type="button"
          class="icon-btn star-btn"
          aria-label={`Favorite ${name}`}
          aria-pressed={favorite}
          onClick={onFavorite}
        >
          <StarIcon filled={favorite} />
        </button>
      )}
    </li>
  );
}
