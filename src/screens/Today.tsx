// Today (home): one day's summary and log. Routes: #/today follows the current day (and rolls
// over at midnight); #/today/YYYY-MM-DD shows a specific day. The date heading opens History.
import { useRef, useState } from 'preact/hooks';
import { primeKeyboard } from '../components/BottomSheet';
import { DaySummary } from '../components/DaySummary';
import { EntryList } from '../components/EntryList';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '../components/icons';
import { Screen } from '../components/Screen';
import { dismissToast, showToast } from '../components/Toast';
import { mascotPrefs, type LogEntry } from '../db/model';
import { deleteLogEntry, restoreLogEntry, useDayEntries } from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import { dayTotal } from '../lib/calories';
import {
  addDays,
  diffDays,
  formatDate,
  formatDayLabel,
  formatMonth,
  isValidDateKey,
  monthOf,
  type DateKey,
} from '../lib/dates';
import { href, replaceRoute } from '../lib/router';
import { TodayMascot } from '../mascot/TodayMascot';
import { useTodayKey } from '../lib/useToday';
import { AddSheet, type AddSession } from './AddSheet';
import { BackupNudge } from './BackupNudge';
import { EditEntrySheet } from './EditEntrySheet';

export interface TodayProps {
  params?: string[];
}

/** Show `date` on Today; today itself uses the bare route so it keeps following the clock. */
export function goToDay(date: DateKey, today: DateKey): void {
  if (date === today) replaceRoute('today');
  else replaceRoute('today', date);
}

export function Today({ params = [] }: TodayProps) {
  const today = useTodayKey();
  const requested = params[0];
  const date = requested && isValidDateKey(requested) ? requested : today;
  const isToday = date === today;

  const settings = useAppSettings();
  const entries = useDayEntries(date);

  const [addSession, setAddSession] = useState<AddSession | null>(null);
  const [editing, setEditing] = useState<LogEntry | null>(null);
  const sessionCount = useRef(0);

  const openAdd = () => {
    primeKeyboard('text'); // must run inside the tap, so iOS opens the keyboard (search box)
    dismissToast(); // an old "Added …" toast would sit on top of the sheet
    sessionCount.current += 1;
    setAddSession({ date, id: sessionCount.current });
  };

  const handleDelete = async (entry: LogEntry) => {
    setEditing(null);
    const deleted = await deleteLogEntry(entry.id);
    if (!deleted) return;
    showToast({
      message: `Deleted ${deleted.name}`,
      actions: [{ label: 'Undo', onClick: () => void restoreLogEntry(deleted) }],
    });
  };

  return (
    <Screen
      title={formatDayLabel(date, today)}
      class="screen--fab"
      header={<DayHeader date={date} today={today} />}
    >
      <DaySummary
        eaten={entries ? dayTotal(entries) : undefined}
        goal={settings.dailyCalorieGoal}
        mascot={
          // Bean reacts to today, so it only shows on today.
          isToday && mascotPrefs(settings).enabled ? (
            <TodayMascot today={today} settings={settings} />
          ) : undefined
        }
      />

      <BackupNudge today={today} />

      {entries && (
        <EntryList
          entries={entries}
          showMeals={settings.showMeals}
          onSelect={setEditing}
          emptyTitle={isToday ? 'Nothing logged yet today' : 'Nothing logged on this day'}
          emptyText="Tap Add to log a meal or snack."
        />
      )}

      <button type="button" class="btn btn-primary fab" onClick={openAdd}>
        <PlusIcon /> Add
      </button>

      <AddSheet
        session={addSession}
        showMeals={settings.showMeals}
        onClose={() => setAddSession(null)}
        onAdjust={setEditing}
      />
      <EditEntrySheet
        entry={editing}
        showMeals={settings.showMeals}
        onClose={() => setEditing(null)}
        onDelete={(entry) => void handleDelete(entry)}
      />
    </Screen>
  );
}

function relativeText(date: DateKey, today: DateKey): string {
  const days = diffDays(today, date);
  if (days === 0 || days === -1 || days === 1) return formatDate(date, today);
  return days < 0 ? `${-days} days ago` : `In ${days} days`;
}

function DayHeader({ date, today }: { date: DateKey; today: DateKey }) {
  const isToday = date === today;
  return (
    <header class="screen-header day-header">
      <div class="day-heading">
        <h1 class="screen-title day-title" tabIndex={-1}>
          {formatDayLabel(date, today)}
        </h1>
        <p class="day-subtitle">
          {relativeText(date, today)}
          <ChevronDownIcon />
        </p>
        {/* The whole heading opens the History calendar on this day's month. */}
        <a
          class="day-heading-link"
          href={href('history', monthOf(date), date)}
          aria-label={`Open calendar, ${formatMonth(monthOf(date))}`}
        />
      </div>
      <div class="day-nav">
        {!isToday && (
          <button type="button" class="pill" onClick={() => goToDay(today, today)}>
            Today
          </button>
        )}
        <button
          type="button"
          class="icon-btn"
          aria-label="Previous day"
          onClick={() => goToDay(addDays(date, -1), today)}
        >
          <ChevronLeftIcon />
        </button>
        <button
          type="button"
          class="icon-btn"
          aria-label="Next day"
          onClick={() => goToDay(addDays(date, 1), today)}
        >
          <ChevronRightIcon />
        </button>
      </div>
    </header>
  );
}
