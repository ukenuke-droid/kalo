import type { ComponentChildren } from 'preact';
import { formatCalories, summarizeDay } from '../lib/calories';
import { ProgressRing } from './ProgressRing';

interface DaySummaryProps {
  /** Calories eaten; undefined while the day is loading. */
  eaten: number | undefined;
  goal: number;
  /** Shown beside the ring, above Eaten / Goal (the mascot). */
  mascot?: ComponentChildren;
}

/**
 * The big summary on Today: a ring with calories left (or over), plus eaten and goal.
 * Over the goal is shown plainly and calmly: a full ring in a warm neutral color and "N over".
 */
export function DaySummary({ eaten, goal, mascot }: DaySummaryProps) {
  if (eaten === undefined) {
    return (
      <section class="card summary" aria-label="Day summary" aria-busy="true">
        <ProgressRing progress={0} label="Loading" />
      </section>
    );
  }

  const day = summarizeDay(eaten, goal);
  const isOver = day.over > 0;
  const eatenText = formatCalories(day.eaten);
  const goalText = formatCalories(day.goal);
  const label = isOver
    ? `${eatenText} of ${goalText} calories eaten. Over by ${formatCalories(day.over)}.`
    : `${eatenText} of ${goalText} calories eaten. ${formatCalories(day.remaining)} left.`;

  const stats = (
    <dl class="summary-stats">
      <div class="summary-stat">
        <dt>Eaten</dt>
        <dd>{eatenText}</dd>
      </div>
      <div class="summary-stat">
        <dt>Goal</dt>
        <dd>{goalText}</dd>
      </div>
    </dl>
  );

  return (
    <section class="card summary" aria-label="Day summary" data-over={isOver ? 'true' : undefined}>
      <ProgressRing progress={day.progress} tone={isOver ? 'over' : 'normal'} label={label}>
        <span class="ring-value">{formatCalories(isOver ? day.over : day.remaining)}</span>
        <span class="ring-caption">{isOver ? 'over' : 'left'}</span>
      </ProgressRing>
      {mascot ? (
        <div class="summary-side">
          {mascot}
          {stats}
        </div>
      ) : (
        stats
      )}
    </section>
  );
}
