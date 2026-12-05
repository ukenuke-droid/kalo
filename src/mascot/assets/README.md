# Bean's art — how to swap it

Each mood is one standalone SVG file in this folder. Replace a file with your own art (same file
name) and rebuild; no code changes are needed.

| File | Mood | Shown when |
|---|---|---|
| `idle.svg` | idle | default; also the neutral mood for very low days |
| `happy.svg` | happy | just logged an entry or a weigh-in |
| `cheer.svg` | cheer | first log of the day, streak milestone, weigh-in trend toward the goal |
| `cozy.svg` | cozy | over the goal, or a weigh-in moved away from the goal |
| `sleepy.svg` | sleepy | after 10 pm (until 5 am) with nothing logged today |
| `proud.svg` | proud | a whole number of weeks logged every day |

## The contract

- **Plain SVG with `viewBox="0 0 120 120"`** (square). It's drawn into a 76×76 box on Today and
  116×116 in the Settings preview. Leave a little room at the bottom for the shadow; things may
  poke outside the box (`overflow: visible`).
- **No `width`/`height` needed**, no scripts, no external images or fonts (the app is offline).
- **Avoid `id`s** (gradients, clip paths): the same SVG can be on screen twice and ids would clash.
  Flat fills are safest. If you need a gradient, give it a unique id per file.
- **Colors are fixed in the file.** Pick colors that read on both the light (`#ffffff` card) and
  dark (`#1a201d` card) backgrounds; dark mode dims the art very slightly with a CSS filter.
- The files are inlined into the page (imported with `?raw`), so CSS can reach inside them.

## Optional class hooks (animations)

Whole-body motion (the idle bob's wrapper, the tap wiggle, the fade/scale when the mood changes)
runs on wrapper elements outside the SVG, so **art without any of these classes still moves**.
To get the finer animations, put these classes on groups/shapes:

| Class | Used by | Animation |
|---|---|---|
| `bean-body` | all moods | breathe/bob (idle), hop (happy), bounce (cheer), rock (cozy), deep breaths (sleepy), puffed chest (proud). Wrap the whole character, but not the shadow, sparkles, confetti, steam or Zzz. |
| `bean-eyes` | idle, cheer | blink (squashes vertically) |
| `bean-sprout` | idle | sway, pivoting at its bottom |
| `bean-sparkle` | happy | twinkle (the first three are staggered) |
| `bean-confetti` | cheer | the group puffs up and fades, every 3.2 s |
| `bean-steam-puff` | cozy | rises and fades (two staggered) |
| `bean-z` | sleepy | drifts up and fades (three staggered) |
| `bean-medal` | proud | swings, pivoting at its top |
| `bean-shadow`, `bean-torso`, `bean-arm`, `bean-face`, `bean-cheek`, `bean-mouth`, `bean-blanket`, `bean-mug` | — | not animated; just names |

**One catch:** a CSS animation replaces an element's `transform` attribute. Don't put a
`transform="…"` attribute on an element that carries one of the animated hooks above; wrap it in a
`<g>` and put the hook on the wrapper instead (the sleepy sprout's tilt is on its own `<g>` for
this reason, and sleepy's sprout isn't animated).

With reduced motion turned on, none of the hook animations run: moods simply fade in.
