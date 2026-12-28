import { EntityShareDialog, entityTarget } from '@ismou-workspace/app-react';
import { AVAILABILITY_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import type { ProviderSummary } from '@ismou-workspace/contracts';
import { useMessages } from '../../translations';
import type { CalendarEntity } from '../model/entities';

/** Who reaches a calendar: whole, or its busy times only where the source tells them. */
export function CalendarShareDialog({
  calendar,
  availabilityProviders,
  onClose,
  onLeft,
}: {
  calendar: CalendarEntity;
  availabilityProviders: readonly ProviderSummary[];
  onClose: () => void;
  onLeft: () => void;
}) {
  const t = useMessages();
  const busy = availabilityProviders.some((provider) => provider.id === calendar.providerId);
  return (
    <EntityShareDialog
      open
      onClose={onClose}
      onLeft={onLeft}
      title={t.deletion.shareTitle(calendar.data.name)}
      text={t.calendars.shareText}
      targets={[entityTarget(calendar)]}
      {...(busy && {
        extraLevel: {
          label: t.calendars.busyOnly,
          hint: t.calendars.busyHint,
          targetOf: (target) => ({ ...target, type: AVAILABILITY_TYPE_ID }),
        },
      })}
    />
  );
}
