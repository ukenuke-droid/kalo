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

(Filled in by M0 once the scaffold exists.)
