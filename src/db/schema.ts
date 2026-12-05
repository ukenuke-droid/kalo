// Dexie database + schema versions. Only src/db/repo.ts should import this.
//
// Rules: never edit a published version. Any schema change is a new `this.version(n)` with its own
// stores() delta and, if data needs reshaping, an .upgrade() migration. Bump SCHEMA_VERSION in
// model.ts to match.
//
// Index notes:
// - Only fields listed here are indexed; everything else is still stored (Dexie is schemaless
//   for non-indexed fields), so adding a plain field never needs a new version.
// - IndexedDB can't index booleans, so `favorite`/`archived` aren't indexed: the food and recipe
//   lists are small enough to filter in memory.
import Dexie, { type EntityTable } from 'dexie';
import type { Food, LogEntry, Recipe, Settings, WeightEntry } from './model';

export const DB_NAME = 'kalo';

export class KaloDB extends Dexie {
  foods!: EntityTable<Food, 'id'>;
  recipes!: EntityTable<Recipe, 'id'>;
  logEntries!: EntityTable<LogEntry, 'id'>;
  weights!: EntityTable<WeightEntry, 'id'>;
  settings!: EntityTable<Settings, 'id'>;

  constructor(name: string = DB_NAME) {
    super(name);

    this.version(1).stores({
      // Add sheet: recents by lastUsedAt, the rest by useCount, search/sort by name.
      foods: 'id, name, lastUsedAt, useCount',
      recipes: 'id, name, lastUsedAt, useCount',
      // Today/History: entries for a day or a date range. sourceId finds a food's/recipe's logs.
      logEntries: 'id, date, sourceId',
      // One weigh-in per day: the unique date index enforces the upsert rule.
      weights: 'id, &date',
      // Single row, id 'singleton'.
      settings: 'id',
    });
  }
}

export const db = new KaloDB();
