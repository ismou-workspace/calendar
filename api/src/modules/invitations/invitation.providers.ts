import type { TypeProvider } from '@ismou-workspace/app-server';
import { CALENDAR_INVITATION_OPERATIONS } from '@ismou-workspace/calendar-contracts';
import type { ProviderEntity } from '@ismou-workspace/contracts';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { requireMethod } from '../calendars/calendar.providers';
import type { CalendarEventRepository } from '../events/calendar-event.repository';
import type { AccountDirectory } from './account';
import { messageOf } from './message';
import type { OutboxRepository, OutboxRow } from './outbox.repository';

export interface InvitationProviderOptions {
  outbox: OutboxRepository;
  events: Pick<CalendarEventRepository, 'findOwned' | 'patch'>;
  account: AccountDirectory;
}

const SendingAddressSchema = z.email().max(254).toLowerCase();

const entityOf = (row: OutboxRow): ProviderEntity => ({
  id: row.id,
  parentId: null,
  url: null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.createdAt.toISOString(),
  data: {
    method: row.method,
    to: row.recipients,
    from: row.from,
    title: row.snapshot.events[0]?.event.title ?? '',
  },
});

/** `calendar.invitation`: the messages waiting to be emailed, read by whoever sends them. */
export function createInvitationProvider({
  outbox,
  events,
  account,
}: InvitationProviderOptions): TypeProvider {
  function rowOf(ownerId: string, id: string): OutboxRow {
    const row = outbox.find(id);
    if (!row || row.ownerId !== ownerId) {
      throw new HTTPException(404, { message: 'No such invitation.' });
    }
    return row;
  }

  return {
    list: async () => [],
    read: async ({ ownerId }, id) => entityOf(rowOf(ownerId, id)),
    operations: {
      [CALENDAR_INVITATION_OPERATIONS.message]: async ({ ownerId }, id, request) => {
        requireMethod(request, 'GET');
        const row = rowOf(ownerId, id);
        const asked = SendingAddressSchema.safeParse(new URL(request.url).searchParams.get('from'));
        if (!asked.success) throw new HTTPException(400, { message: 'Which address: `?from=`.' });
        const from = asked.data;
        // Kept: the next messages of the event leave from the same address.
        if (row.method !== 'REPLY' && events.findOwned(ownerId, row.eventId)) {
          events.patch(row.eventId, { organizerAddress: from });
        }
        const organizer = { name: account.nameOf(ownerId), address: from };
        return Response.json(messageOf(row, organizer));
      },
    },
  };
}
