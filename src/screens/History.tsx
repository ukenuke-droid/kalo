// History: a month calendar reached from Today's date heading (not a tab).
// Route: #/history/YYYY-MM[/YYYY-MM-DD] — the month shown, plus the day Today was showing (marked
// in the grid; the back button returns there). Tapping a day opens it on Today, fully editable.
import { useMemo } from 'preact/hooks';
import { ChevronLeftIcon, ChevronRightIcon } from '../components/icons';
import { useDayTotals } from '../db/repo';
import { useAppSettings } from '../lib/appSettings';
import {
  dayStatus,
  gridRange,
  monthGrid,
  weekdayLabels,
  weeklyAverages,
  type CalendarDay,
  type DayStatus,
} from '../lib/calendar';
import { formatCalories } from '../lib/calories';
import {
  addMonths,
  formatDayLabel,
  formatDayRange,
  formatFullDate,
  formatMonth,
  isValidDateKey,
  isValidMonthKey,
  monthOf,
  parseDateKey,
  type DateKey,
  type MonthKey,
} from '../lib/dates';
import { replaceRoute } from '../lib/router';
import { useTodayKey } from '../lib/useToday';
import { goToDay } from './Today';

export interface HistoryProps {
  params?: string[];
}

const WEEKDAYS = weekdayLabels();

export function History({ params = [] }: HistoryProps) {
  const today = useTodayKey();
  const thisMonth = monthOf(today);
  const [requestedMonth, requestedFrom] = params;
  // Future months hold only future days, which are inert: never show one.
  const month =
    requestedMonth && isValidMonthKey(requestedMonth) && requestedMonth <= thisMonth
      ? requestedMonth
      : thisMonth;
  const from = requestedFrom && isValidDateKey(requestedFrom) ? requestedFrom : undefined;

  const goal = useAppSettings().dailyCalorieGoal;
  const weeks = useMemo(() => monthGrid(month), [month]);
  const range = gridRange(weeks);
  const totals = useDayTotals(range.from, range.to);
  const averages = totals ? weeklyAverages(weeks, totals) : undefined;

  const showMonth = (next: MonthKey) =>
    from ? replaceRoute('history', next, from) : replaceRoute('history', next);
  const backTo = from ?? today;

  return (
    <main class="screen history">
      <div class="history-top">
        <button type="button" class="pill back-pill" onClick={() => goToDay(backTo, today)}>
          <ChevronLeftIcon /> {formatDayLabel(backTo, today)}
        </button>
        {month !== thisMonth && (
          <button type="button" class="pill" onClick={() => showMonth(thisMonth)}>
            This month
          </button>
        )}
      </div>
      <header class="screen-header day-header">
        <h1 class="screen-title day-title" tabIndex={-1}>
          {formatMonth(month)}
        </h1>
        <div class="day-nav">
          <button
            type="button"
            class="icon-btn"
            aria-label="Previous month"
            onClick={() => showMonth(addMonths(month, -1))}
          >
            <ChevronLeftIcon />
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label="Next month"
            disabled={month >= thisMonth}
            onClick={() => showMonth(addMonths(month, 1))}
          >
            <ChevronRightIcon />
          </button>
        </div>
      </header>

      <section class="card calendar" aria-label={`Calendar, ${formatMonth(month)}`}>
        <div class="cal-weekdays" aria-hidden="true">
          {WEEKDAYS.map((d) => (
            <span key={d.long}>{d.short}</span>
          ))}
        </div>
        <div class="cal-grid" aria-busy={totals ? undefined : 'true'}>
          {weeks.flat().map((day) => (
            <CalendarCell
              key={day.date}
              day={day}
              today={today}
              selected={day.date === from}
              total={totals?.get(day.date)}
              status={totals ? dayStatus(totals.get(day.date), goal) : 'none'}
            />
          ))}
        </div>
        <ul class="cal-legend" aria-label="Legend">
          <li>
            <span class="cal-dot" data-status="under" /> At or under goal
          </li>
          <li>
            <span class="cal-dot" data-status="over" /> Over goal
          </li>
          <li>
            <span class="cal-dot" data-status="none" /> Not logged
          </li>
        </ul>
        <p class="cal-note">Days are compared with your current goal of {formatCalories(goal)}.</p>
      </section>

      <section class="card week-card" aria-labelledby="week-avg-title">
        <h2 id="week-avg-title" class="entry-group-title">
          Weekly average
        </h2>
        <p class="week-note">Per logged day. Days with nothing logged don’t count.</p>
        {averages && (
          <ul class="week-list">
            {averages.map((week) => (
              <li key={week.from} class="week-row">
                <span class="week-range">{formatDayRange(week.from, week.to)}</span>
                {week.average !== null ? (
                  <span class="week-value">
                    <span class="week-avg">
                      {formatCalories(week.average)} <span class="week-unit">cal</span>
                    </span>
                    <span class="week-days">
                      {week.loggedDays} {week.loggedDays === 1 ? 'day' : 'days'}
                    </span>
                  </span>
                ) : (
                  <span class="week-value week-empty">
                    {week.from > today ? 'Coming up' : 'Not logged'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

interface CalendarCellProps {
  day: CalendarDay;
  today: DateKey;
  selected: boolean;
  total: number | undefined;
  status: DayStatus;
}

function cellLabel(date: DateKey, today: DateKey, total: number | undefined, status: DayStatus) {
  const parts = [formatFullDate(date)];
  if (date === today) parts.unshift('Today');
  if (status === 'none') parts.push('nothing logged');
  else
    parts.push(
      `${formatCalories(total ?? 0)} calories, ${status === 'over' ? 'over' : 'within'} goal`,
    );
  return parts.join(', ');
}

function CalendarCell({ day, today, selected, total, status }: CalendarCellProps) {
  const number = parseDateKey(day.date).getDate();
  const isToday = day.date === today;
  const classes = ['cal-day'];
  if (!day.inMonth) classes.push('cal-day--outside');
  if (isToday) classes.push('cal-day--today');
  if (selected) classes.push('cal-day--selected');

  // Future days are inert: no button, no indicator.
  if (day.date > today) {
    classes.push('cal-day--future');
    return (
      <span class={classes.join(' ')} aria-hidden="true">
        <span class="cal-num">{number}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      class={classes.join(' ')}
      data-status={status}
      aria-label={cellLabel(day.date, today, total, status)}
      aria-current={isToday ? 'date' : undefined}
      onClick={() => goToDay(day.date, today)}
    >
      <span class="cal-num">{number}</span>
      <span class="cal-dot" data-status={status} aria-hidden="true" />
    </button>
  );
}
