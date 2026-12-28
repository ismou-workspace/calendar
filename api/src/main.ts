import { createLogger, startHttpServer } from '@ismou-workspace/server-kit';
import { createCalendarApp } from './calendar.app';
import { loadCalendarConfig } from './calendar.config';
import { openCalendarDatabase } from './database/calendar-database';

const logger = createLogger({ name: 'calendar-api' });
const config = loadCalendarConfig();
const { database, close } = openCalendarDatabase(config);
const app = createCalendarApp({ database, config, logger, runBackgroundJobs: true });
startHttpServer({ app, port: config.port, name: 'calendar-api', logger, onShutdown: close });
