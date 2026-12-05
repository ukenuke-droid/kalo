# CLAUDE.md — Kalo

Kalo is an offline-first iPhone PWA calorie + weight tracker. **`PROJECT.md` is the spec — read it fully before working.** `PROGRESS.md` tracks milestone status and decisions made so far; read it too.

## How work is organized

- An organizer session runs the project. Each milestone (M0, M1, …) is built in its **own session**, one at a time, in this folder on the `main` branch.
- A milestone session builds **only its milestone**. Don't start the next one, and don't build anything PROJECT.md marks as optional/later (e.g. M7 barcode scanning).
- Before finishing a milestone:
  1. `npm run lint`, `npm test` and `npm run build` all pass.
  2. Update `PROGRESS.md`: mark the milestone done, list what was built, any decisions/deviations from PROJECT.md, known issues, and a short **"Check on the phone"** list for Lukas.
  3. Commit everything to `main` with a message like `M1: data layer + Today log`. Do **not** push — the organizer pushes after reviewing.
- If you hit a genuine product decision PROJECT.md doesn't settle, pick the option most in line with the spec's guiding principle (fewest taps, neutral copy), note it in PROGRESS.md, and keep going. Only stop for something that truly blocks the milestone.

## Rules (from PROJECT.md §10, plus project conventions)

- Keep dependencies minimal. Don't add any runtime library not listed in PROJECT.md §2 without asking. Dev tooling (eslint, prettier, @types, testing helpers like fake-indexeddb / @testing-library/preact) is fine.
- All DB access goes through `src/db/repo.ts`. Screens never import Dexie directly.
- Any schema change = a new Dexie version with a migration; never edit an old version.
- All date math goes through `src/lib/dates.ts` (local `YYYY-MM-DD`; never UTC by accident).
- Prioritize iPhone Safari in standalone mode: safe areas, ≥44px tap targets, inputs ≥16px font, `inputmode` on number fields.
- Copy is neutral and encouraging. Never shame over-goal days; no red alarm styling.
- No network calls, analytics or third-party services.

## Commands

- `npm run dev` — dev server at `http://localhost:5173/kalo/` (no service worker in dev).
- `npm run build` — typecheck (`tsc --noEmit`) + production build into `dist/` (includes `sw.js` + manifest).
- `npm run preview` — serve `dist/` at `http://localhost:4173/kalo/`; use this to test the PWA/offline behavior.
- `npm run lint` — ESLint (zero warnings allowed) + `prettier --check`. `npm run format` fixes formatting.
- `npm test` — Vitest, once (jsdom). `npm run test:watch` to watch. Tests live in `tests/`.
- `npm run icons` — regenerate `public/favicon.svg` + `public/icons/*.png` from the design in `scripts/generate-icons.mjs` (commit the output).

Deploy: pushing to `main` runs `.github/workflows/deploy.yml` (lint → test → build → GitHub Pages).

## Code map

- `src/app.tsx` — tab shell; maps hash routes to screens. `src/lib/router.ts` — hash router (`parseHash`, `href`, `navigate`, `useHashRoute`). Add new routes in `app.tsx`.
- `src/lib/pwa.ts` — service worker registration (prompt mode: updates wait for the user). `subscribePwa`/`applyUpdate` are there for the M6 update toast.
- `src/components/Screen.tsx` — standard screen layout (safe areas + large title). `TabBar.tsx`, `icons.tsx`.
- `src/styles/tokens.css` — all colors/spacing as CSS variables, light + dark. If you change `--bg`, also change the `theme-color` metas in `index.html` and `BG_LIGHT` in `vite.config.ts`.
- ESLint blocks importing `dexie` from `src/screens/`, `src/components/` and `src/app.tsx` (use `src/db/repo.ts`).
- `.gitattributes` forces LF; Prettier matches (`endOfLine: lf`). Markdown files are excluded from Prettier.
- Data (M1): `src/db/model.ts` — types + defaults (no Dexie; screens may import it). `src/db/schema.ts` — Dexie DB; version 1 already has all five tables (only `repo.ts` imports it). `src/db/repo.ts` — every read/write, plus reactive hooks (`useLive`, `useSettingsState`, `useDayEntries`). Tests use `fake-indexeddb` (loaded in `tests/setup.ts`, which also clears all data after each test).
- Libs (M1): `src/lib/dates.ts` (local `DateKey` math + labels), `useToday.ts` (`useTodayKey`, midnight rollover), `calories.ts`, `validation.ts` (parsing, friendly messages, limits), `meals.ts`, `appSettings.ts` (settings context provided by the shell: `useAppSettings()`). Tests run with `TZ=America/New_York` (`vite.config.ts` `test.env`).
- Components (M1): `BottomSheet` (+ `primeKeyboard()`: call it inside the tap handler when a sheet should open with the keyboard up), `Toast` (`showToast()` from anywhere; `<ToastHost>` lives in the shell), `NumberField`, `TextField`, `SegmentedControl`, `ProgressRing`, `DaySummary`, `EntryList`. Styles: `src/styles/components.css`, `screens.css`.
- Screens (M1): `FirstRun` (shown by `app.tsx` until a settings row exists), `Today` (`#/today` follows the clock, `#/today/YYYY-MM-DD` shows a given day; `goToDay()`), `EditEntrySheet`, `Settings` (goals card). Screens receive the route's `params`. `replaceRoute()` in the router navigates without a history entry.
- Foods (M2): repo has food CRUD + `archiveFood`/`unarchiveFood` (never hard-delete), `logFood` → `{entry, previous}` with `undoLog`, `copyEntries` + `deleteLogEntries`, `listLoggables`/`logLoggable` (the Add sheet's item source; M3 adds recipes there), hooks `useFoods`, `useLoggables`. `src/lib/foodPicker.ts`: `Loggable`, `pickerSections`, `searchLoggables`, `matchesSearch`. `src/lib/useLongPress.ts`.
- Screens (M2): `Foods` (library), `FoodEditorSheet`, `FoodForm` (shared fields), `AddSheet` (search, quick entry, sections; panels Adjust / New food / Copy). Components: `SearchField`, `Checkbox`; `BottomSheet` `class` prop (`sheet--tall`) and `primeKeyboard('text')`.
- Recipes (M3): `calories.ts` `ingredientCalories`/`recipeTotal`/`recipePerServing` (exact; round only for display). Repo: recipe CRUD + `archiveRecipe`/`unarchiveRecipe` (never hard-delete), `duplicateRecipe` (+ `copyName`), `logRecipe` → `{entry, previous}` (same `undoLog`), `recipeToLoggable`; `listLoggables`/`logLoggable` cover foods + recipes (`Loggable.kind: 'food' | 'recipe'`), hook `useRecipes`. Ingredients from saved foods snapshot name + calories at add time.
- Screens (M3): `Foods` (shared `Library` list for Foods | Recipes), `RecipeEditorSheet` (main form + panels: food picker / ingredient; `logDate` prop). Components: `SubPanel` (moved out of `AddSheet`).
- History (M4): `dates.ts` month helpers (`MonthKey`, `isValidMonthKey`, `monthOf`, `addMonths`, `daysInMonth`, `first/lastDayOfMonth`, `weekday`, `startOfWeek`, `formatMonth`, `formatFullDate`, `formatDayRange`). `src/lib/calendar.ts`: `monthGrid` (Sunday-first, 4–6 rows with neighbouring days), `gridRange`, `weekdayLabels`, `dayStatus`, `weeklyAverages`. Repo: `getDayTotals(from, to)` → `Map` (one `date`-index range query), hook `useDayTotals`.
- Screens (M4): `History` at `#/history/YYYY-MM[/YYYY-MM-DD]` (month + the day Today came from); not a tab — `app.tsx` `ROUTES` maps each route to `{screen, tab}`. Today's heading is a link there (`.day-heading-link`).
- Weight (M5): repo `upsertWeight` → `{entry, previous?}` (looks the date up first; never trips the unique `&date` index) + `undoWeightSave`, `getWeightForDate`, `updateWeight` (weight/note only), `deleteWeight`/`restoreWeight` (restore refuses to overwrite a newer same-day entry), `listWeights` (oldest first), `listWeightsBetween`, `getLatestWeight`, hook `useWeights`. `WeightEntry.updatedAt` optional. `saveSettings({goalWeightLb: undefined})` clears the goal weight. Validation: `checkWeight`, `checkGoalWeight`, `roundWeight` (0.1 lb), `LIMITS.weightMin/Max`.
- Libs (M5): `src/lib/trend.ts` `movingAverage` (trailing 7 calendar days, real weigh-ins only); `src/lib/weight.ts` ranges (`WEIGHT_RANGES`, `rangeStart`, `inDateRange`), `weightStats`, formatting (`formatWeight`, `formatChange`, `DIRECTION_ARROW`); `src/lib/chartScale.ts` (`linearScale`, `niceStep`, `yAxis`, `goalInView`, `timeTicks`). `dates.ts` `formatMonthDay`, `formatShortMonth`.
- Screens (M5): `Weight` (Weigh-in card, chart card, stats, list), `EditWeightSheet`; `components/WeightChart.tsx` (SVG, viewBox 340×200). Settings has the goal weight field in the goals card.
- Backup (M6): `src/lib/backup.ts` (pure): file format v1 (`buildBackup`, `serializeBackup`, `parseBackup` → friendly `BACKUP_ERRORS`), `summarizeData`/`describeSummary`, `mergeBackupData` (by id, newer `updatedAt` wins; weigh-ins by date, `createdAt` when no `updatedAt`; phone's settings kept), CSV (`csvField`, `logEntriesCsv`, `weightsCsv`), reminder timing (`shouldNudgeBackup`, `snoozeUntil`, `lastBackupText`). Repo: `exportAllData`, `importBackup(file, 'replace' | 'merge')` (one transaction), `markBackedUp`, `snoozeBackupNudge`, `getDataSummary`/`useDataSummary`. `Settings.backupNudgeSnoozedUntil` (optional). `saveSettings` drops keys patched to `undefined`.
- Libs (M6): `src/lib/fileShare.ts` (`shareOrDownload` → shared/downloaded/cancelled/needs-tap, `readFileText`), `src/lib/storage.ts` (`requestPersistentStorage`, status for Settings), `src/lib/pwa.ts` lazy-loads `virtual:pwa-register`, foreground `registration.update()`, `setPwaStateForTests`. Build constants `__APP_VERSION__`/`__BUILD_TIME__` (`src/env.d.ts`).
- Screens (M6): `Settings` (Goals, Today/meals switch, Backup, Install on iPhone, About, Delete all data), `RestoreBackup` (button + file input + preview sheet; also on `FirstRun`), `BackupNudge` (Today), `backupActions.ts` (`exportBackup`, `exportCsv`). Components: `Switch`, `UpdateToast` (+ `usePwaState`; rendered as a child of `<ToastHost>`, which now takes pinned children).
- Mascot (M6b): `src/mascot/moods.ts` (pure): `selectMood(input)` → `{mood, reason, streak, until?}` (precedence + reaction windows documented at the top), `loggingStreak`, `isStreakMilestone`, `isFullWeek`, `isLowDay`, `isOverGoal`, `isSleepyHour`, `crossedFiveTowardGoal`, `MOODS`. `lines.ts`: `LINES` (10+ per mood, < 60 chars, tone-tested) + `pickLine`. `Mascot.tsx` (art + tap wiggle + bubble; `quiet`, `size`), `TodayMascot.tsx` (live snapshot → mood, re-checks on a timer). `assets/*.svg` one per mood + `assets/README.md` (swap contract, CSS hooks). Styles `src/styles/mascot.css`.
- Repo/settings (M6b): `getMascotSnapshot(today)` / `useMascotSnapshot`. `Settings.mascotEnabled` / `mascotName` / `mascotQuiet` (optional; `mascotPrefs()` fills defaults; `MASCOT_DEFAULT_NAME`, `MASCOT_NAME_MAX` in `model.ts`); validated in `backup.ts` `readSettings`. `DaySummary` `mascot` slot. Settings: Mascot card; hidden "Mascot preview" card = tap the About version line 5 times.
- Note for milestone sessions: if editing `CLAUDE.md` is blocked, put the code-map lines in your PROGRESS.md section under "For the organizer" and the organizer adds them.
