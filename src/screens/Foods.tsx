// Foods tab (PROJECT.md §5.3): the saved-food library. Search, favorite star, tap to edit, archive
// (soft delete) with Undo, and an "Archived" list to restore from.
//
// The Foods | Recipes control is already here; M3 replaces the Recipes placeholder with the
// recipe list (same row and search patterns).
import { useRef, useState } from 'preact/hooks';
import { primeKeyboard } from '../components/BottomSheet';
import { ChevronDownIcon, FoodsIcon, PlusIcon, StarIcon } from '../components/icons';
import { Placeholder, Screen } from '../components/Screen';
import { SearchField } from '../components/SearchField';
import { SegmentedControl } from '../components/SegmentedControl';
import { showToast } from '../components/Toast';
import type { Food } from '../db/model';
import { archiveFood, unarchiveFood, updateFood, useFoods } from '../db/repo';
import { formatCalories } from '../lib/calories';
import { matchesSearch } from '../lib/foodPicker';
import { FoodEditorSheet, type FoodEditorTarget } from './FoodEditorSheet';

type Library = 'foods' | 'recipes';

const LIBRARY_OPTIONS = [
  { value: 'foods', label: 'Foods' },
  { value: 'recipes', label: 'Recipes' },
] as const;

export function Foods() {
  const [library, setLibrary] = useState<Library>('foods');
  const [editor, setEditor] = useState<FoodEditorTarget | null>(null);
  const newCount = useRef(0);

  const newFood = (name?: string) => {
    primeKeyboard('text'); // inside the tap, so iOS opens the keyboard with the sheet
    newCount.current += 1;
    setEditor({ kind: 'new', id: newCount.current, name });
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

  return (
    <Screen
      title="Foods"
      actions={
        library === 'foods' && (
          <button
            type="button"
            class="icon-btn icon-btn-accent"
            aria-label="New food"
            onClick={() => newFood()}
          >
            <PlusIcon />
          </button>
        )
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

      {library === 'foods' ? (
        <FoodLibrary onEdit={(food) => setEditor({ kind: 'edit', food })} onNew={newFood} />
      ) : (
        <Placeholder icon={<FoodsIcon />} title="Recipes are on the way">
          Soon you’ll build recipes from your foods and log a serving in a tap.
        </Placeholder>
      )}

      <FoodEditorSheet
        target={editor}
        onClose={() => setEditor(null)}
        onArchive={(food) => void archive(food)}
        onRestore={(food) => void restore(food)}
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
  const [query, setQuery] = useState('');
  if (!foods || !archived) return null;

  const q = query.trim();
  const shown = q ? foods.filter((f) => matchesSearch(f.name, q)) : foods;
  const shownArchived = q ? archived.filter((f) => matchesSearch(f.name, q)) : archived;

  return (
    <>
      {(foods.length > 0 || archived.length > 0) && (
        <SearchField
          label="Search foods"
          placeholder="Search foods"
          value={query}
          onValue={setQuery}
        />
      )}

      {foods.length === 0 && !q && (
        <section class="card placeholder">
          <div class="placeholder-icon">
            <FoodsIcon />
          </div>
          <h2 class="placeholder-title">No saved foods yet</h2>
          <p class="placeholder-text">
            Save the foods you eat often, then log them from Add in one tap.
          </p>
          <button type="button" class="btn btn-primary" onClick={() => onNew()}>
            <PlusIcon /> New food
          </button>
        </section>
      )}

      {shown.length > 0 && <FoodRows foods={shown} onEdit={onEdit} />}

      {q && shown.length === 0 && (
        <section class="entries-empty">
          <p class="entries-empty-title">No foods match “{q}”</p>
          <button type="button" class="btn btn-quiet" onClick={() => onNew(q)}>
            Create food “{q}”
          </button>
        </section>
      )}

      {shownArchived.length > 0 && (
        <details class="archived" open={q ? true : undefined}>
          <summary class="archived-summary">
            Archived ({shownArchived.length})
            <ChevronDownIcon />
          </summary>
          <p class="archived-note">Archived foods stay out of Add. Tap one to restore it.</p>
          <FoodRows foods={shownArchived} onEdit={onEdit} />
        </details>
      )}
    </>
  );
}

function FoodRows({ foods, onEdit }: { foods: Food[]; onEdit: (food: Food) => void }) {
  return (
    <ul class="entry-list food-list">
      {foods.map((food) => (
        <li key={food.id} class="food-item">
          <button type="button" class="entry-row" onClick={() => onEdit(food)}>
            <span class="entry-name">{food.name}</span>
            {food.servingLabel && <span class="entry-detail">{food.servingLabel}</span>}
            <span class="entry-cal">
              {formatCalories(food.calories)} <small>cal</small>
            </span>
          </button>
          {!food.archived && (
            <button
              type="button"
              class="icon-btn star-btn"
              aria-label={`Favorite ${food.name}`}
              aria-pressed={food.favorite}
              onClick={() => void updateFood(food.id, { favorite: !food.favorite })}
            >
              <StarIcon filled={food.favorite} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
