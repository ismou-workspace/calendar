import type { TypeProvider } from '@ismou-workspace/app-server';
import { CreateCalendarToolSchema } from '@ismou-workspace/calendar-contracts';
import type { CalendarEnvelope } from './calendar.envelope';
import type { CalendarService } from './calendar.service';

/** A new calendar proposes this colour. */
export const NEW_CALENDAR_COLOR = 'lilac';

export interface CalendarToolsOptions {
  service: () => CalendarService;
  envelope: CalendarEnvelope;
}

export function createCalendarTools({
  service,
  envelope,
}: CalendarToolsOptions): NonNullable<TypeProvider['tools']> {
  return {
    async create(call, { input }) {
      const { name, color = NEW_CALENDAR_COLOR } = CreateCalendarToolSchema.parse(input);
      const calendar = service().create(call.ownerId, { name, color });
      return { entity: envelope.one(call.actorId, calendar) };
    },
  };
}
