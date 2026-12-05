// Bean (PROJECT.md §6b): renders one mood's art with its animation, and on tap a small wiggle
// plus a speech bubble with a random line from that mood's pool. Quiet mode keeps the
// animations and drops the bubbles. The art lives in ./assets (one SVG per mood; see
// ./assets/README.md for the swap contract), the animations in src/styles/mascot.css.
import { useEffect, useRef, useState } from 'preact/hooks';
import cheerSvg from './assets/cheer.svg?raw';
import cozySvg from './assets/cozy.svg?raw';
import happySvg from './assets/happy.svg?raw';
import idleSvg from './assets/idle.svg?raw';
import proudSvg from './assets/proud.svg?raw';
import sleepySvg from './assets/sleepy.svg?raw';
import { pickLine } from './lines';
import type { Mood } from './moods';

export const MASCOT_ART: Readonly<Record<Mood, string>> = {
  idle: idleSvg,
  happy: happySvg,
  cheer: cheerSvg,
  cozy: cozySvg,
  sleepy: sleepySvg,
  proud: proudSvg,
};

/** Accessible description: "Bean is cozy". */
export const MOOD_TEXT: Readonly<Record<Mood, string>> = {
  idle: 'is hanging out',
  happy: 'is happy',
  cheer: 'is cheering',
  cozy: 'is cozy',
  sleepy: 'is sleepy',
  proud: 'is proud',
};

/** How long a speech bubble stays up. */
export const BUBBLE_MS = 4500;
/** Length of the tap wiggle (matches mascot.css). */
export const WIGGLE_MS = 600;

export interface MascotProps {
  mood: Mood;
  name: string;
  /** Animations only, no speech bubbles. */
  quiet?: boolean;
  /** 'large' for the Settings preview. */
  size?: 'normal' | 'large';
  /** Injectable for tests. */
  random?: () => number;
}

interface Bubble {
  text: string;
  id: number;
  /** A line belongs to its mood: when the mood changes, the bubble is gone. */
  mood: Mood;
}

export function Mascot({ mood, name, quiet = false, size = 'normal', random }: MascotProps) {
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [wiggle, setWiggle] = useState(0); // 0 = still; otherwise counts taps
  const timers = useRef<{ bubble?: number; wiggle?: number }>({});
  const lastLine = useRef<string | null>(null);

  useEffect(() => {
    const t = timers.current;
    return () => {
      window.clearTimeout(t.bubble);
      window.clearTimeout(t.wiggle);
    };
  }, []);

  const tap = () => {
    const t = timers.current;
    setWiggle((n) => n + 1);
    window.clearTimeout(t.wiggle);
    t.wiggle = window.setTimeout(() => setWiggle(0), WIGGLE_MS);
    if (quiet) return;
    const text = pickLine(mood, lastLine.current, random);
    lastLine.current = text;
    setBubble((prev) => ({ text, id: (prev?.id ?? 0) + 1, mood }));
    window.clearTimeout(t.bubble);
    t.bubble = window.setTimeout(() => setBubble(null), BUBBLE_MS);
  };

  return (
    <div
      class={`mascot${size === 'large' ? ' mascot--large' : ''}`}
      data-mood={mood}
      data-quiet={quiet ? 'true' : undefined}
    >
      <button
        type="button"
        class="mascot-button"
        aria-label={`${name} ${MOOD_TEXT[mood]}`}
        onClick={tap}
      >
        {/* Two animation names take turns, so a tap during a wiggle restarts it without
            remounting the art. */}
        <span
          class={`mascot-wiggle${wiggle ? ` is-wiggling wiggle-${wiggle % 2 ? 'a' : 'b'}` : ''}`}
          aria-hidden="true"
        >
          {/* Keyed by mood, so a new mood mounts fresh and plays its entrance. */}
          <span
            key={mood}
            class="mascot-art"
            dangerouslySetInnerHTML={{ __html: MASCOT_ART[mood] }}
          />
        </span>
      </button>
      {!quiet && (
        <div class="mascot-bubble-slot" aria-live="polite">
          {bubble && bubble.mood === mood && (
            <p key={bubble.id} class="mascot-bubble">
              <span class="mascot-bubble-name">{name}</span>
              <span class="mascot-bubble-text">{bubble.text}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
