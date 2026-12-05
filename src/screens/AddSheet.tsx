// The Add sheet (PROJECT.md §5.2), the most important screen: built for speed.
//
// Main panel: search (focused, keyboard up), the meal picker when meals are on, quick entry, then
// Favorites → Recent → the rest by use. Tapping an item logs one serving right away, closes the
// sheet and shows "Added … · Undo / Adjust". ⋯ (or a long press) opens the Adjust panel to pick
// servings first. A search with no results offers "Create food '…'". At the bottom: copy from
// another day.
//
// Items are `Loggable`s (lib/foodPicker.ts), so M3's recipes slot into the same lists.
import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BottomSheet } from '../components/BottomSheet';
import { Checkbox } from '../components/Checkbox';
import { ChevronLeftIcon, CopyIcon, MoreIcon } from '../components/icons';
import { NumberField } from '../components/NumberField';
import { SearchField } from '../components/SearchField';
import { SegmentedControl } from '../components/SegmentedControl';
import { TextField } from '../components/TextField';
import { showToast } from '../components/Toast';
import { MEALS, QUICK_ADD_NAME, type LogEntry, type Meal } from '../db/model';
import {
  addLogEntry,
  copyEntries,
  createFood,
  deleteLogEntries,
  deleteLogEntry,
  listEntriesForDate,
  logFood,
  logLoggable,
  undoLog,
  useLive,
  useLoggables,
  type LogResult,
} from '../db/repo';
import { dayTotal, entryCalories, formatCalories, formatServings } from '../lib/calories';
import { addDays, formatDayLabel, isValidDateKey, todayKey, type DateKey } from '../lib/dates';
import { pickerSections, searchLoggables, type Loggable } from '../lib/foodPicker';
import { MEAL_LABELS, MEAL_OPTIONS, mealForTime } from '../lib/meals';
import { useLongPress } from '../lib/useLongPress';
import {
  checkCalories,
  checkFoodName,
  checkQuantity,
  entryTotalError,
  parseNumber,
} from '../lib/validation';
import { FoodForm } from './FoodForm';

export interface AddSession {
  /** Day the entry goes to, fixed when the sheet opened (even if midnight passes meanwhile). */
  date: DateKey;
  /** Changes on every open, so the sheet starts fresh each time. */
  id: number;
}

interface AddSheetProps {
  /** null = closed. */
  session: AddSession | null;
  showMeals: boolean;
  onClose: () => void;
  /** The toast's "Adjust": edit the entry that was just logged. */
  onAdjust: (entry: LogEntry) => void;
}

export function AddSheet({ session, showMeals, onClose, onAdjust }: AddSheetProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const title = session ? `Add to ${formatDayLabel(session.date)}` : 'Add';
  return (
    <BottomSheet
      open={session !== null}
      onClose={onClose}
      title={title}
      initialFocus={searchRef}
      class="sheet--tall"
    >
      {session && (
        <AddContent
          key={session.id}
          date={session.date}
          showMeals={showMeals}
          searchRef={searchRef}
          onClose={onClose}
          onAdjust={onAdjust}
        />
      )}
    </BottomSheet>
  );
}

type Panel =
  | { kind: 'main' }
  | { kind: 'adjust'; item: Loggable }
  | { kind: 'create'; name: string }
  | { kind: 'copy' };

interface AddContentProps {
  date: DateKey;
  showMeals: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onAdjust: (entry: LogEntry) => void;
}

function AddContent({ date, showMeals, searchRef, onClose, onAdjust }: AddContentProps) {
  const [panel, setPanel] = useState<Panel>({ kind: 'main' });
  const [query, setQuery] = useState('');
  const [meal, setMeal] = useState<Meal>(() => mealForTime());
  const busy = useRef(false);
  const entryMeal = showMeals ? meal : undefined;

  /** After a log: close the sheet and offer Undo / Adjust. */
  const finish = (name: string, undo: () => Promise<void>, entry?: LogEntry, verb = 'Added') => {
    onClose();
    const where = date === todayKey() ? '' : ` to ${formatDayLabel(date)}`;
    showToast({
      message: `${verb} ${name}${where}`,
      actions: [
        { label: 'Undo', onClick: () => void undo() },
        ...(entry ? [{ label: 'Adjust', onClick: () => onAdjust(entry) }] : []),
      ],
    });
  };

  /** Run one log action at a time (a fast double tap logs once). */
  const once = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await action();
    } catch (err) {
      console.error(err);
      showToast({ message: 'That didn’t save. Please try again.' });
    } finally {
      busy.current = false;
    }
  };

  const logItem = (item: Loggable, quantity = 1) =>
    once(async () => {
      const result: LogResult = await logLoggable(item, { date, quantity, meal: entryMeal });
      finish(item.name, () => undoLog(result), result.entry);
    });

  const back = () => setPanel({ kind: 'main' });

  if (panel.kind === 'adjust') {
    return (
      <AdjustPanel
        item={panel.item}
        showMeals={showMeals}
        meal={meal}
        onMeal={setMeal}
        onBack={back}
        onLog={(quantity) => logItem(panel.item, quantity)}
      />
    );
  }

  if (panel.kind === 'create') {
    return (
      <SubPanel title="New food" onBack={back}>
        <CreateFoodForm
          name={panel.name}
          onSubmit={async (input) => {
            await once(async () => {
              const food = await createFood(input);
              const result = await logFood(food.id, { date, meal: entryMeal });
              finish(food.name, () => undoLog(result), result.entry);
            });
          }}
        />
      </SubPanel>
    );
  }

  if (panel.kind === 'copy') {
    return (
      <CopyPanel
        date={date}
        showMeals={showMeals}
        onBack={back}
        onCopy={(from, onlyMeal) =>
          once(async () => {
            const copies = await copyEntries({ from, to: date, meal: onlyMeal });
            onClose();
            const n = copies.length;
            showToast({
              message: `Copied ${n} ${n === 1 ? 'entry' : 'entries'} to ${formatDayLabel(date)}`,
              actions: [
                { label: 'Undo', onClick: () => void deleteLogEntries(copies.map((e) => e.id)) },
              ],
            });
          })
        }
      />
    );
  }

  return (
    <div class="add-main">
      <div class="add-search">
        <SearchField
          label="Search foods"
          placeholder="Search foods"
          value={query}
          onValue={setQuery}
          inputRef={searchRef}
          // The Search key just hides the keyboard so the list is in view.
          onSubmit={() => searchRef.current?.blur()}
        />
      </div>
      {showMeals && (
        <SegmentedControl label="Meal" options={MEAL_OPTIONS} value={meal} onChange={setMeal} />
      )}
      <PickList
        query={query}
        onLog={(item) => void logItem(item)}
        onAdjust={(item) => setPanel({ kind: 'adjust', item })}
        onCreate={(name) => setPanel({ kind: 'create', name })}
        quickEntry={
          <QuickEntry
            onAdd={(input) =>
              once(async () => {
                if (input.saveAsFood) {
                  const food = await createFood({ name: input.name, calories: input.calories });
                  const result = await logFood(food.id, { date, meal: entryMeal });
                  finish(food.name, () => undoLog(result), result.entry, 'Saved and added');
                } else {
                  const entry = await addLogEntry({
                    date,
                    caloriesPerUnit: input.calories,
                    name: input.name,
                    meal: entryMeal,
                  });
                  finish(
                    entry.name,
                    async () => {
                      await deleteLogEntry(entry.id);
                    },
                    entry,
                  );
                }
              })
            }
          />
        }
      />
      <button
        type="button"
        class="btn btn-secondary btn-block copy-btn"
        onClick={() => setPanel({ kind: 'copy' })}
      >
        <CopyIcon /> Copy from another day
      </button>
    </div>
  );
}

// ---- main panel: the lists ----

interface PickListProps {
  query: string;
  onLog: (item: Loggable) => void;
  onAdjust: (item: Loggable) => void;
  onCreate: (name: string) => void;
  quickEntry: ComponentChildren;
}

function PickList({ query, onLog, onAdjust, onCreate, quickEntry }: PickListProps) {
  const items = useLoggables();
  const q = query.trim();
  if (!items) return <>{quickEntry}</>;

  if (q) {
    const results = searchLoggables(items, q);
    if (results.length === 0) {
      return (
        <>
          <section class="pick-empty">
            <p class="pick-empty-title">No saved foods match “{q}”</p>
            <button type="button" class="btn btn-primary btn-block" onClick={() => onCreate(q)}>
              Create food “{q}”
            </button>
          </section>
          {quickEntry}
        </>
      );
    }
    return <PickSection title="Results" items={results} onLog={onLog} onAdjust={onAdjust} />;
  }

  const { favorites, recent, rest } = pickerSections(items);
  return (
    <>
      {quickEntry}
      {items.length === 0 && (
        <p class="pick-hint">
          Foods you save show up here, ready to log in one tap. Check “Save as food” above, or add
          them in the Foods tab.
        </p>
      )}
      <PickSection title="Favorites" items={favorites} onLog={onLog} onAdjust={onAdjust} />
      <PickSection title="Recent" items={recent} onLog={onLog} onAdjust={onAdjust} />
      <PickSection
        title={favorites.length + recent.length > 0 ? 'More foods' : 'Your foods'}
        items={rest}
        onLog={onLog}
        onAdjust={onAdjust}
      />
    </>
  );
}

interface PickSectionProps {
  title: string;
  items: Loggable[];
  onLog: (item: Loggable) => void;
  onAdjust: (item: Loggable) => void;
}

function PickSection({ title, items, onLog, onAdjust }: PickSectionProps) {
  if (items.length === 0) return null;
  const id = `pick-${title.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <section class="pick-section" aria-labelledby={id}>
      <h3 id={id} class="entry-group-title pick-title">
        {title}
      </h3>
      <ul class="entry-list">
        {items.map((item) => (
          <PickRow key={`${item.kind}:${item.id}`} item={item} onLog={onLog} onAdjust={onAdjust} />
        ))}
      </ul>
    </section>
  );
}

function PickRow({
  item,
  onLog,
  onAdjust,
}: {
  item: Loggable;
  onLog: (item: Loggable) => void;
  onAdjust: (item: Loggable) => void;
}) {
  const longPress = useLongPress(() => onAdjust(item));
  return (
    <li class="pick-item">
      <button type="button" class="entry-row pick-row" onClick={() => onLog(item)} {...longPress}>
        <span class="entry-name">{item.name}</span>
        <span class="entry-detail">{item.servingLabel ?? '1 serving'}</span>
        <span class="entry-cal">
          {formatCalories(item.calories)} <small>cal</small>
        </span>
      </button>
      <button
        type="button"
        class="icon-btn pick-more"
        aria-label={`Adjust ${item.name}`}
        onClick={() => onAdjust(item)}
      >
        <MoreIcon />
      </button>
    </li>
  );
}

// ---- main panel: quick entry ----

interface QuickInput {
  name: string;
  calories: number;
  saveAsFood: boolean;
}

function QuickEntry({ onAdd }: { onAdd: (input: QuickInput) => Promise<void> }) {
  const [name, setName] = useState('');
  const [calories, setCalories] = useState('');
  const [saveAsFood, setSaveAsFood] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [caloriesError, setCaloriesError] = useState<string | null>(null);

  const submit = async (e: Event) => {
    e.preventDefault();
    const cal = checkCalories(calories);
    const foodName = saveAsFood ? checkFoodName(name) : null;
    setCaloriesError(cal.ok ? null : cal.error);
    setNameError(foodName && !foodName.ok ? 'Name the food to save it.' : null);
    if (!cal.ok || (foodName && !foodName.ok)) return;
    await onAdd({ name, calories: cal.value, saveAsFood });
  };

  return (
    <form class="quick-entry" noValidate onSubmit={submit} aria-labelledby="quick-entry-title">
      <h3 id="quick-entry-title" class="entry-group-title pick-title">
        Quick entry
      </h3>
      <div class="quick-fields">
        <TextField
          label={saveAsFood ? 'Name' : 'Name (optional)'}
          placeholder={QUICK_ADD_NAME}
          value={name}
          onValue={(value) => {
            setName(value);
            setNameError(null);
          }}
          error={nameError}
        />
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
        />
      </div>
      <div class="quick-actions">
        <Checkbox label="Save as food" checked={saveAsFood} onChange={setSaveAsFood} />
        <button type="submit" class="btn btn-primary">
          Add
        </button>
      </div>
    </form>
  );
}

// ---- sub-panels ----

function SubPanel({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ComponentChildren;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Move focus into the panel (unless a field in it already took focus) so keyboard and
  // screen-reader users land on it.
  useEffect(() => {
    if (!panelRef.current?.contains(document.activeElement)) {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, []);
  return (
    <div class="sub-panel" ref={panelRef}>
      <div class="sub-panel-header">
        <button type="button" class="icon-btn" aria-label="Back" onClick={onBack}>
          <ChevronLeftIcon />
        </button>
        <h3 ref={headingRef} class="sub-panel-title" tabIndex={-1}>
          {title}
        </h3>
      </div>
      {children}
    </div>
  );
}

function CreateFoodForm({
  name,
  onSubmit,
}: {
  name: string;
  onSubmit: Parameters<typeof FoodForm>[0]['onSubmit'];
}) {
  const caloriesRef = useRef<HTMLInputElement>(null);
  // The name came from the search; calories is what's left to type.
  useEffect(() => caloriesRef.current?.focus({ preventScroll: true }), []);
  return (
    <FoodForm
      initial={{ name }}
      submitLabel="Save and add"
      caloriesRef={caloriesRef}
      onSubmit={onSubmit}
    />
  );
}

const QUICK_QUANTITIES = [
  { value: '0.5', label: '½' },
  { value: '1', label: '1' },
  { value: '1.5', label: '1½' },
  { value: '2', label: '2' },
];

interface AdjustPanelProps {
  item: Loggable;
  showMeals: boolean;
  meal: Meal;
  onMeal: (meal: Meal) => void;
  onBack: () => void;
  onLog: (quantity: number) => Promise<void>;
}

function AdjustPanel({ item, showMeals, meal, onMeal, onBack, onLog }: AdjustPanelProps) {
  const [quantity, setQuantity] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const parsed = parseNumber(quantity);
  const total =
    parsed !== null && parsed > 0
      ? entryCalories({ caloriesPerUnit: item.calories, quantity: parsed })
      : null;

  const submit = async (e: Event) => {
    e.preventDefault();
    const result = checkQuantity(quantity);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const tooMuch = entryTotalError(item.calories, result.value);
    if (tooMuch) {
      setError(tooMuch);
      return;
    }
    await onLog(result.value);
  };

  return (
    <SubPanel title={item.name} onBack={onBack}>
      <p class="adjust-meta">
        {item.servingLabel ? `${item.servingLabel} · ` : ''}
        {formatCalories(item.calories)} cal per serving
      </p>
      <form class="sheet-form" noValidate onSubmit={submit}>
        <NumberField
          label="Servings"
          inputMode="decimal"
          value={quantity}
          onValue={(value) => {
            setQuantity(value);
            setError(null);
          }}
          error={error}
        />
        <div class="chips" role="group" aria-label="Common servings">
          {QUICK_QUANTITIES.map((q) => (
            <button
              key={q.value}
              type="button"
              class="chip"
              aria-label={`${q.value} servings`}
              aria-pressed={parseNumber(quantity) === Number(q.value)}
              onClick={() => {
                setQuantity(q.value);
                setError(null);
              }}
            >
              {q.label}
            </button>
          ))}
        </div>
        {showMeals && (
          <SegmentedControl label="Meal" options={MEAL_OPTIONS} value={meal} onChange={onMeal} />
        )}
        <p class="entry-total">
          <span>Total</span>
          <span>
            <strong>{total === null ? '—' : formatCalories(total)}</strong> cal
          </span>
        </p>
        <button type="submit" class="btn btn-primary btn-block">
          Add
        </button>
      </form>
    </SubPanel>
  );
}

interface CopyPanelProps {
  date: DateKey;
  showMeals: boolean;
  onBack: () => void;
  onCopy: (from: DateKey, meal?: Meal) => Promise<void>;
}

type CopyScope = Meal | 'all';

function CopyPanel({ date, showMeals, onBack, onCopy }: CopyPanelProps) {
  const [from, setFrom] = useState<DateKey>(() => addDays(date, -1));
  const [scope, setScope] = useState<CopyScope>('all');
  const entries = useLive(() => listEntriesForDate(from), [from]).data;

  const meals = MEALS.filter((m) => entries?.some((e) => e.meal === m));
  const scopeOptions: { value: CopyScope; label: string }[] = [
    { value: 'all', label: 'All' },
    ...meals.map((m) => ({ value: m, label: MEAL_LABELS[m] })),
  ];
  const effectiveScope: CopyScope = scope !== 'all' && !meals.includes(scope) ? 'all' : scope;
  const chosen = (entries ?? []).filter(
    (e) => effectiveScope === 'all' || e.meal === effectiveScope,
  );
  const sameDay = from === date;
  const n = chosen.length;

  return (
    <SubPanel title="Copy from another day" onBack={onBack}>
      <div class="field">
        <label class="field-label" for="copy-from">
          Copy from
        </label>
        {/* The readable label shows; the native date input sits invisibly on top of it, so a
            tap opens the system picker (same trick as Today's date header). */}
        <div class="field-control copy-date">
          <span class="copy-date-label" aria-hidden="true">
            {formatDayLabel(from)}
          </span>
          <input
            id="copy-from"
            class="day-picker"
            type="date"
            value={from}
            onChange={(e) => {
              const value = e.currentTarget.value;
              if (isValidDateKey(value)) setFrom(value);
            }}
          />
        </div>
      </div>

      {showMeals && meals.length > 0 && (
        <SegmentedControl
          label="Which entries"
          options={scopeOptions}
          value={effectiveScope}
          onChange={setScope}
        />
      )}

      {entries && n === 0 && <p class="pick-hint">Nothing logged on {formatDayLabel(from)}.</p>}
      {n > 0 && (
        <ul class="entry-list copy-preview" aria-label="Entries to copy">
          {chosen.map((e) => (
            <li key={e.id} class="entry-row">
              <span class="entry-name">{e.name}</span>
              <span class="entry-detail">
                {formatServings(e.quantity)}
                {showMeals && e.meal ? ` · ${MEAL_LABELS[e.meal]}` : ''}
              </span>
              <span class="entry-cal">
                {formatCalories(entryCalories(e))} <small>cal</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {sameDay && <p class="pick-hint">Pick a different day to copy from.</p>}

      <button
        type="button"
        class="btn btn-primary btn-block copy-submit"
        disabled={n === 0 || sameDay}
        onClick={() => void onCopy(from, effectiveScope === 'all' ? undefined : effectiveScope)}
      >
        {n > 0
          ? `Copy ${n} ${n === 1 ? 'entry' : 'entries'} · ${formatCalories(dayTotal(chosen))} cal`
          : 'Copy'}
      </button>
    </SubPanel>
  );
}
