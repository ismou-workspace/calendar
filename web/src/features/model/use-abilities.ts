import { useAppSession, useEntityAbility } from '@ismou-workspace/app-react';
import {
  availabilityType,
  calendarType,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
  eventType,
} from '@ismou-workspace/calendar-contracts';
import {
  type EntityTypeDefinition,
  isOwnProvider,
  operationPermission,
  type ProviderSummary,
  SHARE_PERMISSION,
  typePermission,
} from '@ismou-workspace/contracts';
import { useMemo } from 'react';
import type { AvailabilityEntity, CalendarEntity, EventEntity } from './entities';

export const providerById = (providers: readonly ProviderSummary[], id: string) =>
  providers.find((provider) => provider.id === id);

/** What the account may do with calendars and events, provider by provider. */
export function useAbilities(
  calendarProviders: readonly ProviderSummary[],
  eventProviders: readonly ProviderSummary[],
) {
  const ability = useEntityAbility();
  const { permissions } = useAppSession();
  return useMemo(() => {
    /** Nothing is written through a source granted for reading only. */
    const may = (
      one: Parameters<typeof ability>[0],
      definition: EntityTypeDefinition,
      provider: ProviderSummary | undefined,
      operation: string,
    ) =>
      !(provider?.writable === false && operationPermission(definition, operation) === 'write') &&
      ability(one, definition, provider, operation);
    const event = (one: EventEntity, operation: string) =>
      may(one, eventType, providerById(eventProviders, one.providerId), operation);
    return {
      event,
      calendar: (one: CalendarEntity, operation: string) =>
        may(one, calendarType, providerById(calendarProviders, one.providerId), operation),
      /** The reader's own colour of busy times. */
      availability: (one: AvailabilityEntity, operation: string) =>
        may(one, availabilityType, providerById(calendarProviders, one.providerId), operation),
      share: (one: CalendarEntity | EventEntity) =>
        one.access.permissions.includes(SHARE_PERMISSION) &&
        permissions.includes(typePermission(one.type, SHARE_PERMISSION)),
      /** Creating events in a calendar, or moving events there. */
      addEvents: (calendar: CalendarEntity) =>
        may(
          { type: EVENT_TYPE_ID, access: calendar.access },
          eventType,
          providerById(eventProviders, calendar.providerId),
          'create',
        ),
      createCalendarAt: (provider: ProviderSummary) =>
        isOwnProvider(provider) &&
        provider.available &&
        provider.operations.includes('create') &&
        permissions.includes(typePermission(calendarType.id, 'write')),
      /** Changed by dragging: a series only where one day of it can be changed alone. */
      movable: (one: EventEntity) =>
        one.data.organizer === null &&
        event(one, 'update') &&
        (one.data.recurrence === null || event(one, EVENT_OPERATIONS.updateOccurrence)),
    };
  }, [ability, permissions, calendarProviders, eventProviders]);
}

export type Abilities = ReturnType<typeof useAbilities>;
