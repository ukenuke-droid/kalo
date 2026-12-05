// Hand-rolled SVG weight chart (no chart library, PROJECT.md §2): daily weigh-ins as small faint
// dots, the 7-day trend as the bold line, and an optional dashed goal line. The SVG scales to the
// card's width; all sizes are in viewBox units (≈ CSS px on a phone).
import { useId } from 'preact/hooks';
import type { WeightEntry } from '../db/model';
import { goalInView, linearScale, timeTicks, yAxis } from '../lib/chartScale';
import { diffDays, type DateKey } from '../lib/dates';
import type { TrendPoint } from '../lib/trend';
import { formatWeight, inDateRange } from '../lib/weight';

const W = 340;
const H = 200;
const M = { top: 10, right: 38, bottom: 24, left: 8 };
const PLOT_R = W - M.right;
const PLOT_B = H - M.bottom;

export interface WeightChartProps {
  /** All weigh-ins, oldest first. */
  entries: readonly WeightEntry[];
  /** The moving average over all weigh-ins (lib/trend.ts), oldest first. */
  trend: readonly TrendPoint[];
  /** First and last day shown. */
  from: DateKey;
  to: DateKey;
  goalLb?: number;
  /** "the last 3 months", for the empty message and the label. */
  rangePhrase: string;
  /** Draw the trend line (false with a single weigh-in: it would only repeat the dot). */
  showTrend: boolean;
}

export function WeightChart({
  entries,
  trend,
  from,
  to,
  goalLb,
  rangePhrase,
  showTrend,
}: WeightChartProps) {
  const clipId = useId();
  const visible = inDateRange(entries, from, to);
  const visibleTrend = showTrend ? inDateRange(trend, from, to) : [];

  if (visible.length === 0) {
    return (
      <div class="weight-chart-empty">
        <p>No weigh-ins in {rangePhrase}.</p>
      </div>
    );
  }

  // The trend point just before the range, so the line runs in from the left edge (clipped).
  const before = showTrend ? trend.filter((p) => p.date < from).at(-1) : undefined;

  const data = [...visible.map((e) => e.weightLb), ...visibleTrend.map((p) => p.trendLb)];
  const dataMin = Math.min(...data);
  const dataMax = Math.max(...data);
  const goalShown = goalLb !== undefined && goalInView(goalLb, dataMin, dataMax);
  const axis = yAxis(goalShown ? [...data, goalLb] : data);

  const span = diffDays(from, to);
  const x = (date: DateKey) =>
    span === 0 ? (M.left + PLOT_R) / 2 : linearScale(0, span, M.left, PLOT_R)(diffDays(from, date));
  const y = linearScale(axis.min, axis.max, PLOT_B, M.top);

  const trendPoints = before ? [before, ...visibleTrend] : visibleTrend;
  const trendPath = trendPoints
    .map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)} ${y(p.trendLb).toFixed(1)}`)
    .join(' ');
  const lastTrend = visibleTrend.at(-1);

  const ticks = timeTicks(from, to);
  const label = describe(visible.length, rangePhrase, visibleTrend);

  return (
    <>
      <svg
        class="weight-chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={M.left - 6} y={0} width={PLOT_R - M.left + 12} height={H} />
          </clipPath>
        </defs>

        {/* Horizontal gridlines + weight labels on the right. */}
        {axis.ticks.map((t) => (
          <g key={t}>
            <line class="chart-grid" x1={M.left} x2={PLOT_R} y1={y(t)} y2={y(t)} />
            <text class="chart-label" x={PLOT_R + 6} y={y(t)} dy="0.35em">
              {formatTick(t, axis.step)}
            </text>
          </g>
        ))}

        {/* Date labels along the bottom. The right margin (weight labels) leaves room for a
          centered label at the right edge; a label at the left edge is anchored inward. */}
        {ticks.map((t) => {
          const tx = x(t.date);
          const anchor = tx > W - 20 ? 'end' : tx < M.left + 18 ? 'start' : 'middle';
          return (
            <text key={t.date} class="chart-label" x={tx} y={H - 6} text-anchor={anchor}>
              {t.label}
            </text>
          );
        })}

        {goalShown && (
          <g class="chart-goal">
            <line x1={M.left} x2={PLOT_R} y1={y(goalLb)} y2={y(goalLb)} />
            <text class="chart-goal-label" x={M.left + 2} y={y(goalLb)} dy="-0.45em">
              Goal
            </text>
          </g>
        )}

        <g clip-path={`url(#${clipId})`}>
          {visible.map((e) => (
            <circle
              key={e.id}
              // Without a trend line (one weigh-in) the dot is all there is, so it gets the color.
              class={showTrend ? 'chart-dot' : 'chart-dot chart-dot-only'}
              cx={x(e.date)}
              cy={y(e.weightLb)}
              r={showTrend ? 2.6 : 4.5}
            />
          ))}
          {trendPoints.length > 1 && <path class="chart-trend" d={trendPath} />}
          {lastTrend && (
            <circle
              class="chart-trend-end"
              cx={x(lastTrend.date)}
              cy={y(lastTrend.trendLb)}
              r={4.5}
            />
          )}
        </g>
      </svg>
      {goalLb !== undefined && !goalShown && (
        <p class="chart-note">Goal ({formatWeight(goalLb)} lb) is outside this view.</p>
      )}
    </>
  );
}

/** Tick text: whole numbers, or one decimal when the step is fractional. */
function formatTick(value: number, step: number): string {
  return Number.isInteger(step) ? String(Math.round(value)) : value.toFixed(1);
}

function describe(count: number, phrase: string, trend: readonly TrendPoint[]): string {
  const weighIns = `${count} weigh-in${count === 1 ? '' : 's'} in ${phrase}`;
  const first = trend[0];
  const last = trend.at(-1);
  if (!first || !last || trend.length < 2) return `Weight chart: ${weighIns}.`;
  return `Weight chart: ${weighIns}. Trend from ${formatWeight(first.trendLb)} to ${formatWeight(last.trendLb)} lb.`;
}
