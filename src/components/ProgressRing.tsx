import type { ComponentChildren } from 'preact';

interface ProgressRingProps {
  /** 0–1 (clamped). */
  progress: number;
  /** Accessible description of the ring, e.g. "1,240 of 2,000 calories eaten". */
  label: string;
  /** 'over' switches to the calm over-goal color (never an alarm color). */
  tone?: 'normal' | 'over';
  size?: number;
  stroke?: number;
  /** Shown in the middle of the ring (decorative; the label carries the meaning). */
  children?: ComponentChildren;
}

export function ProgressRing({
  progress,
  label,
  tone = 'normal',
  size = 176,
  stroke = 14,
  children,
}: ProgressRingProps) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const center = size / 2;
  return (
    <div
      class="ring"
      data-tone={tone}
      role="img"
      aria-label={label}
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle class="ring-track" cx={center} cy={center} r={radius} stroke-width={stroke} />
        <circle
          class="ring-fill"
          cx={center}
          cy={center}
          r={radius}
          stroke-width={stroke}
          stroke-dasharray={circumference}
          stroke-dashoffset={circumference * (1 - clamped)}
          transform={`rotate(-90 ${center} ${center})`}
          // A zero-length round cap still draws a dot; hide it on an empty day.
          opacity={clamped > 0 ? 1 : 0}
        />
      </svg>
      {children && (
        <div class="ring-center" aria-hidden="true">
          {children}
        </div>
      )}
    </div>
  );
}
