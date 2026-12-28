import { type Database, openDatabase } from '@ismou-workspace/server-kit';
import type { CalendarConfig } from '../calendar.config';
import * as schema from './schema';

export type CalendarDatabase = Database<typeof schema>;

/** Opens the calendar database and applies pending migrations. */
export function openCalendarDatabase(
  config: Pick<CalendarConfig, 'databasePath' | 'migrationsFolder'>,
) {
  return openDatabase({
    path: config.databasePath,
    schema,
    migrationsFolder: config.migrationsFolder,
  });
}
