import { entityKey, useHasPermission } from '@ismou-workspace/app-react';
import {
  AVAILABILITY_TYPE_ID,
  AvailabilitySchema,
  CALENDAR_TYPE_ID,
  CalendarSchema,
} from '@ismou-workspace/calendar-contracts';
import type { CalendarReference } from '@ismou-workspace/calendar-contracts/api';
import { typePermission } from '@ismou-workspace/contracts';
import { useMemo } from 'react';
import type { AvailabilityEntity, CalendarEntity } from './entities';
import { useValidEntities } from './use-valid-entities';

const NONE: never[] = [];

/** The calendars of every provider, and the busy times shared with the account. */
export function useCalendars() {
  const calendars = useValidEntities(CALENDAR_TYPE_ID, CalendarSchema);
  const canSeeBusy = useHasPermission(typePermission(AVAILABILITY_TYPE_ID, 'read'));
  const availability = useValidEntities(
    AVAILABILITY_TYPE_ID,
    AvailabilitySchema,
    {},
    { enabled: canSeeBusy },
  );
  const list: CalendarEntity[] = calendars.data?.entities ?? NONE;
  const busyList: AvailabilityEntity[] = availability.data?.entities ?? NONE;
  // A calendar one also sees whole says more than its busy times.
  const busy = useMemo(() => {
    const seen = new Set(list.map(entityKey));
    return busyList.filter((one) => !seen.has(entityKey(one)));
  }, [list, busyList]);
  return {
    calendars: list,
    availabilities: busy,
    providers: calendars.data?.providers ?? NONE,
    availabilityProviders: availability.data?.providers ?? NONE,
    isPending: calendars.isPending,
    failed: calendars.isError && !calendars.data,
    refetch: () => void calendars.refetch(),
  };
}

export function referenceOf(one: CalendarEntity | AvailabilityEntity): CalendarReference {
  return {
    type: one.type === AVAILABILITY_TYPE_ID ? AVAILABILITY_TYPE_ID : CALENDAR_TYPE_ID,
    providerId: one.providerId,
    ownerId: one.ownerId,
    id: one.id,
  };
}

export const referenceKey = ({ type, providerId, ownerId, id }: CalendarReference) =>
  `${type} ${providerId}/${ownerId}/${id}`;
