import { resolve } from 'node:path';
import { IN_MEMORY_DATABASE } from '@ismou-workspace/server-kit';
import { openCalendarDatabase } from '../../src/database/calendar-database';

/** In-memory database migrated with the app's real `drizzle/` folder. */
export function createCalendarTestDatabase() {
  return openCalendarDatabase({
    databasePath: IN_MEMORY_DATABASE,
    migrationsFolder: resolve(import.meta.dirname, '../../drizzle'),
  }).database;
}
