import type { Calendar } from '@ismou-workspace/calendar-contracts';
import { type EntityList, isOwnProvider, type ProviderSummary } from '@ismou-workspace/contracts';
import type { CalendarEntity } from '../events/occurrences';

/** The account's own calendars at one provider. */
export interface CalendarGroup {
  provider: ProviderSummary;
  /** By name. */
  own: CalendarEntity[];
}

/** The calendars the sidebar lists: those shared with the account, then its own by provider. */
export interface CalendarGroups {
  /** Others' calendars shared with the account, at every provider, by name. */
  shared: CalendarEntity[];
  /** This app first, then the others by name. */
  providers: CalendarGroup[];
}

const byName = (left: CalendarEntity, right: CalendarEntity) =>
  left.data.name.localeCompare(right.data.name);

/**
 * The calendars of every provider: those others shared with the account, together, then the
 * account's own by provider (this app first, then the others by name). A provider shows when it
 * stores the account's own calendars (`isOwnProvider`: consented and active; it may be empty, or
 * unreachable for now) or holds some; a bridge turned off or not linked holds none. The shared
 * ones need nothing of the account's at their provider.
 */
export function groupCalendars(
  list: EntityList<Calendar>,
  accountId: string,
  appId: string,
): CalendarGroups {
  const own = (calendar: CalendarEntity) => calendar.ownerId === accountId;
  return {
    shared: list.entities.filter((calendar) => !own(calendar)).sort(byName),
    providers: list.providers
      .map(
        (provider): CalendarGroup => ({
          provider,
          own: list.entities
            .filter((calendar) => calendar.providerId === provider.id && own(calendar))
            .sort(byName),
        }),
      )
      .filter((group) => isOwnProvider(group.provider) || group.own.length > 0)
      .sort(
        (left, right) =>
          Number(right.provider.id === appId) - Number(left.provider.id === appId) ||
          left.provider.name.localeCompare(right.provider.name),
      ),
  };
}

/** Whether a provider can take a new calendar of the account: it stores its own, and creates. */
export function takesNewCalendars(provider: ProviderSummary): boolean {
  return isOwnProvider(provider) && provider.available && provider.operations.includes('create');
}
