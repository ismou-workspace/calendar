import { entityKey, useAppSession } from '@ismou-workspace/app-react';
import type { MenuItem } from '@ismou-workspace/ui';
import { navigateToUrl } from '@ismou-workspace/web-kit';
import {
  ArrowSquareOutIcon,
  CalendarBlankIcon,
  CopyIcon,
  DownloadSimpleIcon,
  EyeIcon,
  PencilSimpleIcon,
  TrashIcon,
  UserPlusIcon,
} from '@phosphor-icons/react';
import { useCallback } from 'react';
import { useMessages } from '../../translations';
import type { Occurrence } from '../model/occurrences';
import { providerById } from '../model/use-abilities';
import { useCalendarDialogs } from '../shell/calendar-dialogs';
import { canSaveIn } from './event-save';
import { useDialogData } from './use-dialog-data';
import { useOpenOccurrence } from './use-open-event';

/** The menu of what the views draw, on a right click or a long press. */
export function useEventMenu() {
  const t = useMessages();
  const { appId, account } = useAppSession();
  const data = useDialogData();
  const dialogs = useCalendarDialogs();
  const open = useOpenOccurrence();
  const { abilities, calendars, eventProviders } = data;

  return useCallback(
    (one: Occurrence): MenuItem[] => {
      const view: MenuItem = {
        id: 'view',
        label: t.menu.view,
        icon: EyeIcon,
        onSelect: () => open(one),
      };
      if (one.kind !== 'event') return [view];
      const { event } = one;
      const provider = providerById(eventProviders, event.providerId);
      const elsewhere: MenuItem[] =
        event.providerId !== appId && event.url && provider
          ? [
              {
                id: 'open-in',
                label: t.detail.openIn(provider.name),
                icon: ArrowSquareOutIcon,
                onSelect: () => navigateToUrl(event.url as string),
              },
            ]
          : [];
      const editable = abilities.event(event, 'update') && event.data.organizer === null;
      if (!editable) {
        // An invitation can still be dropped from one's calendar.
        const droppable = event.data.organizer !== null && abilities.event(event, 'delete');
        return [
          view,
          ...elsewhere,
          ...(droppable
            ? [
                'line' as const,
                {
                  id: 'delete',
                  label: t.common.delete,
                  icon: TrashIcon,
                  danger: true,
                  onSelect: () => dialogs.deleteEvent(one),
                },
              ]
            : []),
        ];
      }
      const targets = calendars.filter(
        (calendar) => calendar.id !== event.parent?.id && canSaveIn(event, calendar, abilities),
      );
      return [
        ...elsewhere,
        {
          id: 'edit',
          label: t.detail.edit,
          icon: PencilSimpleIcon,
          onSelect: () => dialogs.editEvent(one),
        },
        {
          id: 'duplicate',
          label: t.menu.duplicate,
          icon: CopyIcon,
          onSelect: () => dialogs.duplicateEvent(one),
        },
        {
          id: 'export',
          label: t.menu.export,
          icon: DownloadSimpleIcon,
          onSelect: () => dialogs.exportEvent(event),
        },
        ...(event.ownerId === account.id && abilities.share(event)
          ? [
              {
                id: 'share',
                label: t.menu.share,
                icon: UserPlusIcon,
                onSelect: () => dialogs.shareEvent(event),
              },
            ]
          : []),
        ...(targets.length > 0
          ? [
              {
                id: 'move',
                label: t.menu.moveTo,
                icon: CalendarBlankIcon,
                items: targets.map((calendar) => ({
                  id: entityKey(calendar),
                  label: calendar.data.name,
                  onSelect: () => dialogs.moveEvent(one, calendar),
                })),
              },
            ]
          : []),
        'line' as const,
        {
          id: 'delete',
          label: t.common.delete,
          icon: TrashIcon,
          danger: true,
          onSelect: () => dialogs.deleteEvent(one),
        },
      ];
    },
    [t, appId, account.id, abilities, calendars, eventProviders, dialogs, open],
  );
}
