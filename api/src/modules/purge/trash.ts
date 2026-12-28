import type { TrashEmptied, UsageAnswer } from '@ismou-workspace/contracts';
import type { CalendarService } from '../calendars/calendar.service';
import type { CalendarEventService } from '../events/calendar-event.service';

export interface TrashOptions {
  calendars: Pick<CalendarService, 'sizes' | 'purgeTrashed'>;
  events: Pick<CalendarEventService, 'sizes' | 'purgeTrashed'>;
}

/** What an account's calendars and events weigh, and emptying what of them is trashed. */
export function createTrash({ calendars, events }: TrashOptions) {
  function usageOf(accountId: string): UsageAnswer {
    let bytes = 0;
    let trashBytes = 0;
    for (const size of [...calendars.sizes(accountId), ...events.sizes(accountId)]) {
      bytes += size.bytes;
      if (size.trashed) trashBytes += size.bytes;
    }
    return { bytes, trashBytes };
  }

  return {
    usageOf,

    emptyTrash(accountId: string): TrashEmptied {
      const { trashBytes } = usageOf(accountId);
      // Just after now: what was trashed this very millisecond too.
      const before = new Date(Date.now() + 1);
      const items =
        calendars.purgeTrashed(before, accountId) + events.purgeTrashed(before, accountId);
      return { items, bytes: trashBytes };
    },
  };
}
