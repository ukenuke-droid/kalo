import { MEALS, type LogEntry, type Meal } from '../db/model';
import { dayTotal, entryCalories, formatCalories, formatServings } from '../lib/calories';
import { MEAL_LABELS } from '../lib/meals';

interface EntryListProps {
  entries: readonly LogEntry[];
  /** Group under Breakfast / Lunch / Dinner / Snacks headings. */
  showMeals: boolean;
  onSelect: (entry: LogEntry) => void;
  /** Shown when there are no entries. */
  emptyTitle: string;
  emptyText?: string;
}

/** A day's log. Each row: name, servings, calories; tap a row to edit it. */
export function EntryList({ entries, showMeals, onSelect, emptyTitle, emptyText }: EntryListProps) {
  if (entries.length === 0) {
    return (
      <section class="entries-empty">
        <p class="entries-empty-title">{emptyTitle}</p>
        {emptyText && <p class="entries-empty-text">{emptyText}</p>}
      </section>
    );
  }

  if (!showMeals) {
    return (
      <section class="entry-group" aria-label="Entries">
        <Rows entries={entries} onSelect={onSelect} />
      </section>
    );
  }

  const groups: { key: Meal | 'other'; title: string; entries: LogEntry[] }[] = [
    ...MEALS.map((meal) => ({ key: meal, title: MEAL_LABELS[meal], entries: [] as LogEntry[] })),
    { key: 'other', title: 'Other', entries: [] },
  ];
  for (const entry of entries) {
    const group = groups.find((g) => g.key === (entry.meal ?? 'other'))!;
    group.entries.push(entry);
  }

  return (
    <>
      {groups
        .filter((g) => g.entries.length > 0)
        .map((group) => {
          const headingId = `meal-${group.key}`;
          return (
            <section key={group.key} class="entry-group" aria-labelledby={headingId}>
              <div class="entry-group-header">
                <h2 id={headingId} class="entry-group-title">
                  {group.title}
                </h2>
                <span class="entry-group-total">
                  {formatCalories(dayTotal(group.entries))} <small>cal</small>
                </span>
              </div>
              <Rows entries={group.entries} onSelect={onSelect} />
            </section>
          );
        })}
    </>
  );
}

function Rows({
  entries,
  onSelect,
}: {
  entries: readonly LogEntry[];
  onSelect: (entry: LogEntry) => void;
}) {
  return (
    <ul class="entry-list">
      {entries.map((entry) => (
        <li key={entry.id}>
          <button type="button" class="entry-row" onClick={() => onSelect(entry)}>
            <span class="entry-name">{entry.name}</span>
            <span class="entry-detail">{formatServings(entry.quantity)}</span>
            <span class="entry-cal">
              {formatCalories(entryCalories(entry))} <small>cal</small>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
