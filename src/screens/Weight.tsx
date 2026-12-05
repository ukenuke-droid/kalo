// Weight (PROJECT.md §5.4): quick weigh-in, the trend chart with ranges, stats, and the list of
// weigh-ins. Copy stays neutral: a weigh-in going up or down is just a number with an arrow.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ChevronDownIcon, WeightIcon } from '../components/icons';
import { NumberField } from '../components/NumberField';
import { Placeholder, Screen } from '../components/Screen';
import { SegmentedControl } from '../components/SegmentedControl';
import { TextField } from '../components/TextField';
import { showToast } from '../components/Toast';
import { WeightChart } from '../components/WeightChart';
import type { WeightEntry } from '../db/model';
import { deleteWeight, restoreWeight, undoWeightSave, upsertWeight, useWeights } from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import {
  formatDate,
  formatDayLabel,
  formatMonthDay,
  isValidDateKey,
  type DateKey,
} from '../lib/dates';
import { href } from '../lib/router';
import { movingAverage } from '../lib/trend';
import { useTodayKey } from '../lib/useToday';
import { checkWeight, WEIGHT_NOTE_MAX } from '../lib/validation';
import {
  changeDirection,
  DEFAULT_WEIGHT_RANGE,
  DIRECTION_ARROW,
  formatChange,
  formatWeight,
  rangeDef,
  rangeStart,
  WEIGHT_RANGES,
  weightInputText,
  weightStats,
  type WeightRange,
} from '../lib/weight';
import { EditWeightSheet } from './EditWeightSheet';

/** Weigh-ins listed before "Show all". */
const LIST_PREVIEW = 30;

export function Weight() {
  const today = useTodayKey();
  const { goalWeightLb } = useAppSettings();
  const entries = useWeights();
  const [range, setRange] = useState<WeightRange>(DEFAULT_WEIGHT_RANGE);
  const [editing, setEditing] = useState<WeightEntry | null>(null);

  const trend = useMemo(() => movingAverage(entries ?? []), [entries]);

  const handleDelete = async (entry: WeightEntry) => {
    setEditing(null);
    const deleted = await deleteWeight(entry.id);
    if (!deleted) return;
    showToast({
      message: `Deleted ${formatWeight(deleted.weightLb)} lb · ${formatDayLabel(deleted.date, today)}`,
      actions: [
        {
          label: 'Undo',
          onClick: () =>
            void restoreWeight(deleted).then((ok) => {
              if (!ok) showToast({ message: 'That day has a newer weigh-in, so it was kept.' });
            }),
        },
      ],
    });
  };

  return (
    <Screen title="Weight">
      <QuickAdd entries={entries} today={today} />

      {entries && entries.length === 0 && (
        <Placeholder icon={<WeightIcon />} title="No weigh-ins yet">
          Save your first weight above. Your chart and 7-day trend will show up here.
        </Placeholder>
      )}

      {entries && entries.length > 0 && (
        <>
          <section class="card weight-chart-card" aria-label="Weight chart">
            <SegmentedControl
              label="Chart range"
              hideLabel
              options={WEIGHT_RANGES}
              value={range}
              onChange={setRange}
            />
            <WeightChart
              entries={entries}
              trend={trend}
              from={rangeStart(range, today, entries[0]?.date)}
              to={today}
              goalLb={goalWeightLb}
              rangePhrase={rangeDef(range).phrase}
              showTrend={trend.length >= 2}
            />
            <ChartLegend showTrend={trend.length >= 2} />
          </section>

          <Stats entries={entries} range={range} today={today} goalLb={goalWeightLb} />

          <WeightList entries={entries} today={today} onSelect={setEditing} />
        </>
      )}

      <EditWeightSheet
        entry={editing}
        onClose={() => setEditing(null)}
        onDelete={(entry) => void handleDelete(entry)}
      />
    </Screen>
  );
}

// ---- quick add ----

function QuickAdd({ entries, today }: { entries: WeightEntry[] | undefined; today: DateKey }) {
  const [date, setDate] = useState(today);
  // null = untouched: the field shows the prefill (that day's weigh-in, else the latest one).
  const [text, setText] = useState<string | null>(null);
  const [showNote, setShowNote] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Follow the clock: if the form was on "today" when midnight passes, move to the new today.
  const lastToday = useRef(today);
  useEffect(() => {
    if (lastToday.current !== today) {
      setDate((d) => (d === lastToday.current ? today : d));
      lastToday.current = today;
    }
  }, [today]);

  const latest = entries?.at(-1);
  const existing = entries?.find((e) => e.date === date);
  const prefill = existing ?? latest;
  const value = text ?? (prefill ? weightInputText(prefill.weightLb) : '');
  const dayLabel = formatDayLabel(date, today);

  const hint = existing
    ? `${dayLabel} is saved as ${formatWeight(existing.weightLb)} lb. Saving replaces it.`
    : latest
      ? `Last weigh-in: ${formatWeight(latest.weightLb)} lb, ${formatDayLabel(latest.date, today)}.`
      : undefined;

  const submit = async (e: Event) => {
    e.preventDefault();
    if (saving) return;
    const result = checkWeight(value);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaving(true);
    try {
      const saved = await upsertWeight(
        showNote ? { date, weightLb: result.value, note } : { date, weightLb: result.value },
      );
      showToast({
        message: `Saved ${formatWeight(saved.entry.weightLb)} lb for ${dayLabel}`,
        actions: [{ label: 'Undo', onClick: () => void undoWeightSave(saved) }],
      });
      setText(null);
      setNote('');
      setShowNote(false);
      setDate(today);
    } catch (err) {
      console.error(err);
      setError('That didn’t save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form class="card weight-add" noValidate onSubmit={submit} aria-label="Weigh-in">
      <div class="weight-add-head">
        <h2 class="weight-add-title">Weigh-in</h2>
        {/* The readable day shows; a native date input sits invisibly on top (tap = picker). */}
        <div class="weight-date">
          <span class="weight-date-label" aria-hidden="true">
            {dayLabel}
            <ChevronDownIcon />
          </span>
          <input
            class="day-picker"
            type="date"
            aria-label={`Date: ${formatDate(date, today)}`}
            value={date}
            max={today}
            onChange={(ev) => {
              const next = ev.currentTarget.value;
              if (isValidDateKey(next) && next <= today) {
                setDate(next);
                setText(null);
                setError(null);
                setNote('');
                setShowNote(false);
              }
            }}
          />
        </div>
      </div>
      <NumberField
        label="Weight"
        inputMode="decimal"
        suffix="lb"
        large
        placeholder="0.0"
        value={value}
        onValue={(next) => {
          setText(next);
          setError(null);
        }}
        error={error}
        hint={hint}
      />
      {showNote ? (
        <TextField
          label="Note (optional)"
          value={note}
          onValue={setNote}
          maxLength={WEIGHT_NOTE_MAX}
        />
      ) : (
        <button
          type="button"
          class="pill weight-note-toggle"
          onClick={() => {
            setNote(existing?.note ?? '');
            setShowNote(true);
          }}
        >
          {existing?.note ? 'Edit note' : 'Add a note'}
        </button>
      )}
      <button type="submit" class="btn btn-primary weight-save" disabled={saving}>
        Save
      </button>
    </form>
  );
}

// ---- chart legend ----

function ChartLegend({ showTrend }: { showTrend: boolean }) {
  return (
    <ul class="chart-legend" aria-hidden="true">
      {showTrend && (
        <li>
          <span class="legend-trend" />
          7-day trend
        </li>
      )}
      <li>
        <span class="legend-dot" />
        Daily weigh-in
      </li>
    </ul>
  );
}

// ---- stats ----

function Stats({
  entries,
  range,
  today,
  goalLb,
}: {
  entries: WeightEntry[];
  range: WeightRange;
  today: DateKey;
  goalLb: number | undefined;
}) {
  const stats = weightStats(entries, range, today, goalLb);
  const { current, change, changeFrom, toGoal, hasTrend } = stats;
  if (!current) return null;

  const currentSub =
    current.date === today
      ? hasTrend
        ? '7-day average'
        : 'Today'
      : `As of ${formatMonthDay(current.date)}`;

  return (
    <>
      <section class="weight-stats" aria-label="Weight stats">
        <Stat
          label={hasTrend ? 'Trend' : 'Latest'}
          value={formatWeight(current.trendLb)}
          unit="lb"
          sub={currentSub}
        />
        <Stat
          label={`Change · ${rangeDef(range).label}`}
          value={
            change === null
              ? '—'
              : `${DIRECTION_ARROW[changeDirection(change)]} ${formatChange(change)}`
          }
          unit={change === null ? undefined : 'lb'}
          sub={changeFrom ? `Since ${formatMonthDay(changeFrom)}` : 'Needs 2 weigh-ins'}
        />
        {toGoal === null || goalLb === undefined ? (
          <a class="weight-stat weight-stat-link" href={href('settings')}>
            <span class="weight-stat-label">Goal</span>
            <span class="weight-stat-value weight-stat-value-sm">Set a goal weight</span>
          </a>
        ) : (
          <Stat
            label="To goal"
            value={changeDirection(toGoal) === 'flat' ? 'At goal' : formatWeight(Math.abs(toGoal))}
            unit={changeDirection(toGoal) === 'flat' ? undefined : 'lb'}
            sub={`Goal ${formatWeight(goalLb)} lb`}
          />
        )}
      </section>
      {!hasTrend && <p class="weight-note">Your trend line starts with your second weigh-in.</p>}
    </>
  );
}

function Stat({
  label,
  value,
  unit,
  sub,
}: {
  label: string;
  value: string;
  unit?: string;
  sub: string;
}) {
  return (
    <div class="weight-stat">
      <span class="weight-stat-label">{label}</span>
      <span class="weight-stat-value">
        {value}
        {unit && <small> {unit}</small>}
      </span>
      <span class="weight-stat-sub">{sub}</span>
    </div>
  );
}

// ---- list ----

function WeightList({
  entries,
  today,
  onSelect,
}: {
  entries: WeightEntry[];
  today: DateKey;
  onSelect: (entry: WeightEntry) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const newestFirst = [...entries].reverse();
  const shown = showAll ? newestFirst : newestFirst.slice(0, LIST_PREVIEW);
  return (
    <section class="entry-group" aria-labelledby="weigh-ins-title">
      <div class="entry-group-header">
        <h2 id="weigh-ins-title" class="entry-group-title">
          Weigh-ins
        </h2>
        <span class="entry-group-total">{entries.length}</span>
      </div>
      <ul class="entry-list">
        {shown.map((entry) => (
          <li key={entry.id}>
            <button type="button" class="entry-row weight-row" onClick={() => onSelect(entry)}>
              <span class="entry-name">{formatDayLabel(entry.date, today)}</span>
              {entry.note && <span class="entry-detail weight-row-note">{entry.note}</span>}
              <span class="entry-cal">
                {formatWeight(entry.weightLb)} <small>lb</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!showAll && entries.length > LIST_PREVIEW && (
        <button type="button" class="pill weight-show-all" onClick={() => setShowAll(true)}>
          Show all {entries.length}
        </button>
      )}
    </section>
  );
}
