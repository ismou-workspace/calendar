import type { ProviderCall, ProviderInput, TypeProvider } from '@ismou-workspace/app-server';
import {
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
  CalendarInputSchema,
  CalendarPersonalizationSchema,
  ImportReferenceSchema,
  MAX_ICS_IMPORT_BYTES,
} from '@ismou-workspace/calendar-contracts';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import type { CalendarIcsOf } from '../export/calendar-export';
import type { ImportService } from '../invitations/import';
import { createCalendarEnvelope } from './calendar.envelope';
import type { CalendarService } from './calendar.service';
import { createCalendarTools } from './calendar.tools';

function parseOrRefuse<Schema extends z.ZodType>(schema: Schema, value: unknown): z.output<Schema> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new HTTPException(400, { message: parsed.error.issues[0]?.message ?? 'Invalid input.' });
}

/** A body the core passed on, read with a type package's input schema: a 400 when invalid. */
export async function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  input: ProviderInput | null,
): Promise<z.output<Schema>> {
  return parseOrRefuse(schema, input ? await input.json() : undefined);
}

/** The body of an operation taking `POST`. */
export async function operationBody<Schema extends z.ZodType>(
  schema: Schema,
  request: Request,
): Promise<z.output<Schema>> {
  requireMethod(request, 'POST');
  return parseOrRefuse(schema, await request.json().catch(() => undefined));
}

export function requireMethod(request: Request, method: string): void {
  if (request.method !== method) {
    throw new HTTPException(405, { message: `This operation takes ${method}.` });
  }
}

export const done = () => new Response(null, { status: 204 });

/** The calendar a call is limited to, when it acts through a share of one. */
export function sharedCalendarOf({ within }: ProviderCall): string | undefined {
  return within?.type === CALENDAR_TYPE_ID ? within.id : undefined;
}

export interface CalendarProviderOptions {
  appUrl: string;
  /** Reached once requests come in: the service takes the platform's changes. */
  calendarService: () => CalendarService;
  colorsOf: Parameters<typeof createCalendarEnvelope>[0]['colorsOf'];
  imports: () => Pick<ImportService, 'file' | 'undo'>;
  calendarIcs: () => CalendarIcsOf;
}

/** What a form adds around a file. */
const FORM_BYTES = 64 * 1024;

/** The `.ics` of an import, refused before it is read when it is far too large. */
async function importedFile(request: Request): Promise<File> {
  requireMethod(request, 'POST');
  if (Number(request.headers.get('content-length')) > MAX_ICS_IMPORT_BYTES + FORM_BYTES) {
    throw new HTTPException(413, { message: 'This file is too large (5 MB at most).' });
  }
  const form = await request.formData().catch(() => undefined);
  const file = form?.get('file');
  if (!(file instanceof File)) throw new HTTPException(400, { message: 'Expected a file.' });
  return file;
}

/** `calendar.calendar`, as the core reaches it: the owner's calendars. */
export function createCalendarProvider({
  appUrl,
  calendarService: service,
  colorsOf,
  imports,
  calendarIcs,
}: CalendarProviderOptions): TypeProvider {
  const envelope = createCalendarEnvelope({ appUrl, colorsOf });

  return {
    list: async (call) => {
      const calendars = service().list(call.ownerId);
      // A share of one event shows no calendar; a share of a calendar shows it alone.
      const shared = sharedCalendarOf(call);
      const reached = call.within ? calendars.filter(({ id }) => id === shared) : calendars;
      return envelope.many(call.actorId, reached);
    },
    read: async ({ ownerId, actorId }, calendarId) =>
      envelope.one(actorId, service().getCalendar(ownerId, calendarId)),
    create: async ({ ownerId, actorId }, _parentId, input) => {
      const fields = await parseInput(CalendarInputSchema, input);
      return envelope.one(actorId, service().create(ownerId, fields));
    },
    update: async ({ ownerId, actorId }, calendarId, { input }) => {
      const fields = await parseInput(CalendarInputSchema, input);
      return envelope.one(actorId, service().update(ownerId, calendarId, actorId, fields));
    },
    delete: async ({ ownerId }, calendarId) => service().delete(ownerId, calendarId),
    operations: {
      [CALENDAR_OPERATIONS.export]: async ({ ownerId }, calendarId, request) => {
        requireMethod(request, 'GET');
        const calendar = service().getCalendar(ownerId, calendarId);
        const { content } = calendarIcs()(ownerId, calendar);
        return new Response(content, {
          headers: { 'content-type': 'text/calendar; charset=utf-8' },
        });
      },
      [CALENDAR_OPERATIONS.import]: async ({ ownerId }, calendarId, request) => {
        const file = await importedFile(request);
        return Response.json(await imports().file(ownerId, calendarId, file));
      },
      [CALENDAR_OPERATIONS.undoImport]: async ({ ownerId }, calendarId, request) => {
        const { batch } = await operationBody(ImportReferenceSchema, request);
        imports().undo(ownerId, calendarId, batch);
        return done();
      },
      [CALENDAR_OPERATIONS.personalize]: async ({ ownerId, actorId }, calendarId, request) => {
        const { color } = await operationBody(CalendarPersonalizationSchema, request);
        service().personalize(ownerId, calendarId, actorId, color);
        return done();
      },
      [CALENDAR_OPERATIONS.trash]: async ({ ownerId }, calendarId, request) => {
        requireMethod(request, 'POST');
        service().trash(ownerId, calendarId);
        return done();
      },
      [CALENDAR_OPERATIONS.restore]: async ({ ownerId }, calendarId, request) => {
        requireMethod(request, 'POST');
        service().restore(ownerId, calendarId);
        return done();
      },
    },
    tools: createCalendarTools({ service, envelope }),
  };
}
