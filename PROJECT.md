# PROJECT.md — Kalo (iPhone calorie tracker web app)

> **Name:** the app is called **Kalo** (manifest `name`/`short_name`, page title, About screen). GitHub repo: `kalo`, so the Vite `base` is `/kalo/`. The mascot keeps its own working name, "Bean".

## 1. Overview

A personal calorie and weight tracker that replaces Lose It! — no ads, no account, no subscription, no upsells. It is a Progressive Web App (PWA) hosted free on GitHub Pages, installed on iPhone via Safari → Share → **Add to Home Screen**, and runs full-screen and offline.

All data lives locally on the device (IndexedDB). There is no backend and no sync. A second person can install the same URL on their own iPhone and gets their own completely separate data — no profiles or sharing features are needed.

**Guiding principle:** logging a food should take as few taps as possible. Speed of entry beats feature count.

### Scope decisions (locked)
- Single user per device. No accounts, no profiles, no cloud sync.
- Calories only — no macros or micronutrients.
- One fixed daily calorie goal, editable in Settings.
- Weight in **lb** (unit setting may be added later; store raw numbers in lb).
- Manual entry first. Barcode scanning is an **optional, later** milestone (M7) — do not build it unless asked.
- No Apple Health integration (not possible from a web app, and not wanted).

## 2. Tech stack

| Concern | Choice | Notes |
|---|---|---|
| Build | Vite + TypeScript | Static output in `dist/` |
| UI | Preact (+ `preact/hooks`) | Small, React-like. No heavy UI kit. |
| Routing | Simple hash router (or `preact-iso`) | Hash routing avoids GitHub Pages 404s on refresh |
| Storage | IndexedDB via **Dexie** | Versioned schema with migrations |
| PWA | `vite-plugin-pwa` (Workbox) | Precache app shell; fully offline |
| Charts | Hand-rolled SVG | Only one chart (weight trend); no chart library |
| Styling | Plain CSS with CSS variables | Mobile-first, supports light/dark via `prefers-color-scheme` |
| Tests | Vitest | Unit tests for calorie math, date handling, recipe math, import/export |
| Deploy | GitHub Actions → GitHub Pages | Deploy on push to `main` |

No backend, no analytics, no third-party network calls (until optional M7).

## 3. iOS PWA requirements

These matter for it to feel like a real app on iPhone:

- `manifest.webmanifest`: `name`, `short_name`, `display: "standalone"`, `start_url` and `scope` matching the GitHub Pages base path, theme/background colors, icons (192, 512, maskable).
- `apple-touch-icon` (180×180) and `<meta name="apple-mobile-web-app-capable" content="yes">`, `apple-mobile-web-app-status-bar-style`, `viewport-fit=cover`.
- Respect safe areas: `env(safe-area-inset-*)` padding for the notch and home indicator.
- Tap targets ≥ 44px. Number inputs use `inputmode="decimal"` / `"numeric"` so the right keyboard appears.
- Input font-size ≥ 16px (prevents iOS auto-zoom on focus).
- Disable double-tap zoom on controls (`touch-action: manipulation`).
- Call `navigator.storage.persist()` on first launch to reduce the chance iOS evicts data.
- **Important user-facing note (show in Settings / first-run):** iOS keeps Home Screen app storage separate from Safari tabs. Use the app only from the Home Screen icon, and back up regularly.
- Vite `base` must equal `/<repo-name>/` for GitHub Pages.

## 4. Data model (Dexie)

All IDs are string UUIDs (`crypto.randomUUID()`). All timestamps are ISO strings. Dates for daily grouping are local `YYYY-MM-DD` strings (the user's local day; resets at local midnight).

```ts
// Reusable single food item
interface Food {
  id: string;
  name: string;            // "Greek yogurt cup"
  calories: number;        // per serving
  servingLabel?: string;   // "1 cup", "170 g" — free text, display only
  favorite: boolean;
  useCount: number;        // for sorting quick-add
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;       // soft delete so history stays intact
}

// Reusable recipe built from ingredients
interface Recipe {
  id: string;
  name: string;                    // "Turkey chili"
  ingredients: RecipeIngredient[];
  servings: number;                // how many servings the whole batch makes
  servingLabel?: string;           // "1 bowl"
  notes?: string;
  favorite: boolean;
  useCount: number;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
}

interface RecipeIngredient {
  foodId?: string;      // link to a saved Food, OR
  name: string;         // ad-hoc ingredient name
  calories: number;     // calories per one unit of this ingredient
  quantity: number;     // multiplier, e.g. 2.5 (servings of that food)
}
// recipe total = Σ(calories × quantity); per serving = total / servings

// One logged entry for a given day
interface LogEntry {
  id: string;
  date: string;          // local YYYY-MM-DD
  meal?: 'breakfast' | 'lunch' | 'dinner' | 'snack';  // optional grouping
  sourceType: 'quick' | 'food' | 'recipe';
  sourceId?: string;     // Food/Recipe id if applicable
  name: string;          // SNAPSHOT of name at log time
  caloriesPerUnit: number; // SNAPSHOT — editing a food/recipe later must NOT change past logs
  quantity: number;      // servings eaten, e.g. 1, 0.5, 2
  createdAt: string;
  updatedAt: string;
}
// entry calories = round(caloriesPerUnit × quantity)

interface WeightEntry {
  id: string;
  date: string;          // local YYYY-MM-DD; one entry per date (upsert)
  weightLb: number;
  note?: string;
  createdAt: string;
}

interface Settings {
  id: 'singleton';
  dailyCalorieGoal: number;
  goalWeightLb?: number;
  showMeals: boolean;          // whether to group the log by meal
  lastBackupAt?: string;
  schemaVersion: number;
}
```

**Snapshot rule:** log entries copy name and calories at the time of logging. Editing or archiving a Food/Recipe never rewrites history.

**Deletion:** foods and recipes are archived (soft-deleted), not hard-deleted. Log entries and weight entries can be hard-deleted with a confirm step (or an "Undo" toast).

## 5. Screens

Bottom tab bar with 4 tabs: **Today · Foods · Weight · Settings**. History is reached from Today's date header.

### 5.1 Today (home)
- Date header with ◀ ▶ arrows to move between days; tap the date to open a calendar picker (History). A "Today" button appears when you're not on today.
- Big summary: **eaten / goal** and **remaining** (or "over by N"), with a progress ring or bar. Shows over-goal state clearly but neutrally (no red alarm styling, no shaming copy).
- Entry list for the day (grouped by meal if `showMeals`), each row: name, quantity, calories. Tap → edit sheet (quantity, calories, name, meal, delete). Swipe-to-delete optional.
- Big **+ Add** button → Add sheet.

### 5.2 Add sheet (the most important screen)
Opens as a bottom sheet. Optimize for speed.
- Search box at top (autofocus), filtering saved Foods and Recipes together.
- Below the search: **Favorites**, then **Recent** (by `lastUsedAt`), then the rest by `useCount`.
- Tapping an item logs 1 serving immediately with an "Added — Undo / Adjust" toast. Long-press or a ⋯ button opens quantity/meal adjust before logging.
- **Quick entry** row: name (optional) + calories → Add. Checkbox "Save as food" to promote it to a reusable Food.
- If search has no results: offer "Create food '<query>'".
- **Copy from another day** shortcut: copy all entries (or one meal) from yesterday or a picked date.

### 5.3 Foods (library)
- Segmented control: **Foods | Recipes**.
- List with search, favorite star, archive.
- Food editor: name, calories, serving label, favorite.
- Recipe editor:
  - Name, servings the batch makes, serving label, notes.
  - Ingredient list: add from saved Foods (search picker) or ad-hoc (name + calories), each with a quantity.
  - Live totals: total batch calories and **calories per serving**.
  - "Log a serving" button.
  - Duplicate recipe (for variations).

### 5.4 Weight
- Quick add: today's weight (prefilled with last value), Save. Editing the same date overwrites it.
- SVG line chart with range toggle: 1M / 3M / 6M / 1Y / All. Plot daily points plus a 7-day moving-average trend line (the trend line is the one to emphasize, since daily weight is noisy).
- Stats: current (trend), change over the selected range, distance to goal weight (if set).
- List of entries below with edit/delete.

### 5.5 History (calendar)
- Month calendar. Each day shows a small indicator: logged / no log, and under/over goal.
- Tap a day → opens Today view for that date (fully editable).
- Simple weekly average calories for the visible month.

### 5.6 Settings
- Daily calorie goal.
- Goal weight (optional).
- Group by meals on/off.
- **Backup:** Export JSON (uses the iOS share sheet via `navigator.share` with a file when available, otherwise download). Shows "Last backup: N days ago".
- **Restore:** Import JSON with a preview ("This file has X foods, Y recipes, Z log days") and a choice of **Replace all** or **Merge** (merge by id, newer `updatedAt` wins).
- Export CSV of log entries and weights (for spreadsheets).
- Install help: short instructions for Add to Home Screen + the storage note from §3.
- About / version.

## 6. Behavior details

- **Backup nudge:** if `lastBackupAt` is older than 14 days (or never) and there's data, show a dismissible banner on Today.
- **Rounding:** store exact numbers; display calories as whole numbers.
- **Validation:** calories 0–10000 per entry, quantity > 0, weight 50–700 lb. Friendly inline errors, never block with alerts.
- **Dates:** all day math in local time; a utility module owns date strings so nothing uses UTC by accident. Unit-test the day boundary and DST changes.
- **Offline:** everything works with no connection. App update: when a new service worker is waiting, show a small "Update available — Reload" toast rather than auto-reloading mid-entry.
- **Empty states:** first run asks for the daily goal (single screen, skippable with a default of 2000), then lands on Today.
- **Accessibility:** semantic buttons/labels, sufficient contrast, respects reduced motion.

## 6b. Mascot

A small, cute, original mascot lives on the Today screen (beside or above the summary ring) and reacts to the user's habits. Its job is to make the app feel warm and fun, never judgmental.

### Character
- Working concept: **"Bean"**, a small round, soft creature with a little leaf sprout on its head, big dot eyes, rosy cheeks and stubby arms. Pastel palette that works in light and dark mode. The name is editable in Settings.
- Must be an **original design**. It must not resemble any existing character or brand mascot.
- Art is **swappable**: all mascot visuals come from one `mascot/` folder with one asset per mood. The first version is hand-built inline SVG (simple shapes, so moods are easy to animate with CSS). Lukas may replace these with his own art later without code changes.

### Moods (one asset + idle animation each)
| Mood | When | Animation |
|---|---|---|
| `idle` | default | gentle breathing bob, occasional blink |
| `happy` | just logged an entry | small hop + sparkle |
| `cheer` | streak milestone, goal-weight milestone, first log of the day | arms up, confetti puff |
| `cozy` | day finished over goal, or a weigh-in went up | wrapped in a tiny blanket with a mug, calm smile |
| `sleepy` | opened late at night (after ~10 pm) with nothing logged yet | yawning, "Zzz" |
| `proud` | a full week with something logged every day | little medal |

Tapping the mascot makes it do a small wiggle and shows a short speech bubble with a random line from the current mood's pool.

### What it reacts to
- **Logging consistency, not eating less.** Streaks count days with at least one entry logged, not days under goal.
- Logging an entry → `happy`.
- Logging a weigh-in → `happy`. The 7-day trend moving toward the goal weight, or crossing each 5 lb milestone → `cheer`.
- Logging streaks of 3, 7, 14 and 30 days, then every 30 → `cheer` / `proud`.

### Tone rules (important)
- **Never shame, scold, look sad or look disappointed.** Over-goal days and weight going up get `cozy` with supportive lines ("One day doesn't define the week.", "Cozy day. Tomorrow's fresh!").
- **Never praise very low intake.** If a finished day is under 50% of the goal, the mascot shows `idle` with a neutral line. It does not cheer under-eating. It also never says "great job, only X calories".
- No comments about body size or appearance. Praise effort and consistency ("You showed up again!").
- Lines are short (under 60 characters). Keep each mood's pool at 10+ lines so they don't feel repetitive.
- Settings: mascot on/off, rename, and "quiet mode" (animations only, no speech bubbles).

### Implementation notes
- `src/mascot/` → `Mascot.tsx` (renders mood + bubble), `moods.ts` (mood selection logic as a pure function of today's data + streak + weight trend), `lines.ts` (line pools), `assets/` (SVG per mood).
- Mood selection is a pure function, unit-tested against the tone rules above (especially the over-goal and under-50% cases).
- Respect `prefers-reduced-motion`: swap animations for simple fades.

## 7. Project structure

```
/
├─ index.html
├─ vite.config.ts            # base: '/<repo-name>/', PWA plugin
├─ public/
│  ├─ icons/                 # 180, 192, 512, maskable
│  └─ (manifest generated by plugin)
├─ src/
│  ├─ main.tsx
│  ├─ app.tsx                # tab shell + router
│  ├─ db/
│  │  ├─ schema.ts           # Dexie db + versions/migrations
│  │  └─ repo.ts             # all reads/writes go through here
│  ├─ lib/
│  │  ├─ dates.ts            # local YYYY-MM-DD helpers
│  │  ├─ calories.ts         # entry/recipe math
│  │  ├─ trend.ts            # moving average
│  │  └─ backup.ts           # export/import/merge
│  ├─ screens/               # Today, AddSheet, Foods, RecipeEditor, Weight, History, Settings
│  ├─ components/            # BottomSheet, Toast, ProgressRing, NumberField, WeightChart, Calendar
│  └─ styles/
├─ tests/                    # vitest
└─ .github/workflows/deploy.yml
```

## 8. Milestones

Build one milestone at a time. At the end of each: run tests, run the build, and summarize what to check on the phone.

**M0 — Scaffold & deploy**
- Vite + Preact + TS project, lint/format, Vitest.
- PWA plugin, manifest, placeholder icons, iOS meta tags, safe-area layout, tab bar shell.
- GitHub Actions workflow deploying to Pages.
- ✅ Done when: the live URL loads on iPhone, Add to Home Screen opens it full-screen, and it loads in airplane mode.

**M1 — Data layer + Today log**
- Dexie schema, repo layer, date utilities (with tests).
- First-run goal setup. Today screen with summary, day navigation, quick entry (name + calories), edit/delete entries.
- ✅ Done when: entries persist across app restarts, and totals/remaining are correct.

**M2 — Saved foods + fast Add sheet**
- Foods library (CRUD, favorites, archive).
- Add sheet with search, favorites, recents, one-tap logging + Undo, quantity adjust, "save as food", copy from another day.
- ✅ Done when: logging a usual food takes ≤ 3 taps from Today.

**M3 — Recipes**
- Recipe editor with ingredients (saved or ad-hoc), servings, live per-serving calories, duplicate.
- Recipes appear in the Add sheet alongside foods.
- ✅ Done when: editing a recipe does not change previously logged entries (snapshot test).

**M4 — History**
- Calendar month view with logged/under/over indicators, tap to open a day, monthly weekly-average.

**M5 — Weight**
- Weight entry (upsert per date), list, SVG chart with ranges and 7-day trend, goal weight stats.

**M6 — Settings, backup, polish**
- JSON export/import (replace + merge, with tests), CSV export, backup nudge, storage persistence request, install help, update-available toast, dark mode pass, empty states.
- ✅ Done when: export → wipe data → import restores everything identically.

**M6b — Mascot**
- Build the mascot per §6b: SVG moods, idle/reaction animations, line pools, streak tracking, tap-to-wiggle, Settings toggles.
- ✅ Done when: the tone-rule tests pass (no sad or shaming moods, no cheering under-50% days), and each mood can be previewed from a hidden debug toggle in Settings.

**M7 — (Optional, only if requested) Barcode scanning**
- Camera scanning in Safari via a ZXing-based WASM/JS library (Safari has no usable native `BarcodeDetector`).
- Look up UPC/EAN in the Open Food Facts API; prefill name + calories per serving; user confirms; save as Food with a `barcode` field so repeat scans are instant and offline.
- Graceful fallback to manual entry when not found.
- Requires a Dexie schema version bump (add `barcode` index to Food).

## 9. Non-goals

Accounts, cloud sync, sharing between users, macros/micronutrients, Apple Health, exercise tracking, social features, notifications, ads, any paid service.

## 10. Notes for Claude Code

- Keep dependencies minimal; ask before adding any library not listed in §2.
- All DB access goes through `db/repo.ts`. Screens never call Dexie directly.
- Any schema change = a new Dexie version with a migration, never an edit to an old version.
- Prioritize iPhone Safari (standalone mode) for layout testing; desktop is secondary.
- Keep copy neutral and encouraging. Never shame over-goal days.
