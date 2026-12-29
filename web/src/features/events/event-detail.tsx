import {
  entityKey,
  entityQueryKeys,
  readEntity,
  useAppSession,
  useDirectoryAccounts,
  useLauncher,
  useUndoable,
} from '@ismou-workspace/app-react';
import {
  CalendarEventSchema,
  EVENT_TYPE_ID,
  expandOccurrences,
  nearestOccurrence,
  REMINDERS,
} from '@ismou-workspace/calendar-contracts';
import { CORE_PROTOCOL_PATHS } from '@ismou-workspace/contracts';
import { useFormatLocale } from '@ismou-workspace/translations/react';
import {
  Button,
  Dialog,
  Facts,
  GuestChip,
  Notice,
  ReadOnlyNotice,
  Select,
  Skeleton,
  useDelayed,
} from '@ismou-workspace/ui';
import { ApiError, navigateToUrl } from '@ismou-workspace/web-kit';
import { useQuery } from '@tanstack/react-query';
import type { EventAddress } from '../../app.paths';
import { useMessages } from '../../translations';
import { AnswerControl } from '../invitations/answer';
import { useTell } from '../invitations/tell';
import type { EventEntity } from '../model/entities';
import { type EventOccurrence, eventOccurrence } from '../model/occurrences';
import { providerById } from '../model/use-abilities';
import { contactName } from '../model/use-birthdays';
import { useCalendarDialogs } from '../shell/calendar-dialogs';
import { dayTitle } from '../views/calendar-range';
import { Linked } from './linked-text';
import { describeRepeat } from './repeat-words';
import { type DialogData, useDialogData } from './use-dialog-data';
import { useEventOperations } from './use-event-operations';
import { sentenceOfTime } from './when';

export interface EventDetailProps {
  address: EventAddress;
  /** The occurrence's start; the nearest one without it. */
  start: string | null;
  onClose: () => void;
}

/** The occurrence of an event starting at `start`, or the nearest to now. */
function occurrenceOf(event: EventEntity, start: string | null) {
  const at = start && !Number.isNaN(Date.parse(start)) ? new Date(start) : undefined;
  if (at) {
    const found = expandOccurrences(event.data, {
      from: at,
      to: new Date(at.getTime() + 1),
    }).find((one) => one.start.getTime() === at.getTime());
    if (found) return found;
  }
  return (
    nearestOccurrence(event.data, new Date()) ?? {
      start: new Date(event.data.start),
      end: new Date(event.data.end),
    }
  );
}

/** What was pressed, over the page: an event, a birthday, or a busy time. */
export function EventDetail(props: EventDetailProps) {
  const data = useDialogData();
  const { address } = props;
  const contact = data.contacts.contacts.find((one) => entityKey(one) === entityKey(address));
  const availability = data.availabilities.find((one) => entityKey(one) === entityKey(address));
  if (contact) return <BirthdayDetail {...props} data={data} contactKey={entityKey(contact)} />;
  if (availability) return <BusyDetail {...props} data={data} />;
  return <StoredDetail {...props} data={data} />;
}

function BirthdayDetail({
  onClose,
  data,
  contactKey,
  start,
}: EventDetailProps & { data: DialogData; contactKey: string }) {
  const t = useMessages();
  const locale = useFormatLocale();
  const contact = data.contacts.contacts.find((one) => entityKey(one) === contactKey);
  if (!contact) return null;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t.birthdays.title(contactName(contact))}
      actions={
        <>
          <Button onClick={onClose}>{t.common.close}</Button>
          {contact.url && (
            <Button variant="ink" onClick={() => navigateToUrl(contact.url as string)}>
              {t.detail.openContact}
            </Button>
          )}
        </>
      }
    >
      {start && <p>{dayTitle(new Date(start), locale)}</p>}
      <p>{t.detail.birthdayNote}</p>
    </Dialog>
  );
}

function BusyDetail({ address, onClose }: EventDetailProps & { data: DialogData }) {
  const t = useMessages();
  const owner = useDirectoryAccounts([address.ownerId]).get(address.ownerId);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t.events.busy}
      actions={<Button onClick={onClose}>{t.common.close}</Button>}
    >
      <p>{t.detail.busyOnly(owner?.name ?? t.detail.someone)}</p>
    </Dialog>
  );
}

function StoredDetail(props: EventDetailProps & { data: DialogData }) {
  const { address, onClose } = props;
  const t = useMessages();
  const query = useQuery({
    queryKey: [...entityQueryKeys.lists(EVENT_TYPE_ID), 'read', entityKey(address)],
    queryFn: ({ signal }) =>
      readEntity({ type: EVENT_TYPE_ID, ...address, via: null }, CalendarEventSchema, signal),
    retry: false,
  });
  const slow = useDelayed();
  if (query.data) return <LoadedDetail {...props} event={query.data.entity} />;
  if (query.error) {
    const gone = query.error instanceof ApiError && query.error.status === 404;
    return (
      <Dialog
        open
        onClose={onClose}
        title={gone ? t.detail.goneTitle : t.states.failedTitle}
        actions={<Button onClick={onClose}>{t.common.close}</Button>}
      >
        <p>{gone ? t.detail.goneText : t.states.failedText}</p>
      </Dialog>
    );
  }
  return slow ? (
    <Dialog open onClose={onClose} title={t.places.upcoming}>
      <Skeleton className="h-40 w-full rounded-inner" />
    </Dialog>
  ) : null;
}

function LoadedDetail({
  event,
  start,
  onClose,
  data,
}: EventDetailProps & { data: DialogData; event: EventEntity }) {
  const t = useMessages();
  const locale = useFormatLocale();
  const dialogs = useCalendarDialogs();
  const { appId, account, coreUrl } = useAppSession();
  const launcher = useLauncher();
  const operations = useEventOperations(data.zone);
  const { done } = useUndoable();
  const { abilities } = data;
  const calendar = data.calendars.find(
    (one) => one.providerId === event.providerId && one.id === event.parent?.id,
  );
  const owner = useDirectoryAccounts([event.ownerId]).get(event.ownerId);
  const time = occurrenceOf(event, start);
  const occurrence: EventOccurrence = eventOccurrence(event, time, calendar, data.zone);
  const provider = providerById(data.eventProviders, event.providerId);
  const shared = event.access.via?.type === EVENT_TYPE_ID;
  const ownerName = owner?.name ?? t.detail.someone;
  const { organizer, untold } = event.data;
  const tell = useTell();
  const editable = abilities.event(event, 'update') && organizer === null;
  const addresses = event.data.guests.flatMap((guest) => guest.address ?? []);
  const reminds = provider?.operations.includes('remind') === true;
  const series = event.data.recurrence !== null || event.data.series !== null;
  const wholeOnly = series && editable && !abilities.event(event, 'update-occurrence');
  const source = provider?.name ?? event.providerId;

  const contactOf = (address: string | null) =>
    address
      ? data.contacts.contacts.find((contact) =>
          contact.data.emails.some((email) => email.address.toLowerCase() === address),
        )
      : undefined;

  const mail = () => {
    const when = sentenceOfTime(occurrence, locale, t.when);
    const body = [when, event.data.location].filter(Boolean).join(', ');
    const url = new URL(CORE_PROTOCOL_PATHS.open, coreUrl);
    url.searchParams.set(
      'url',
      `mailto:${addresses.join(',')}?subject=${encodeURIComponent(event.data.title)}&body=${encodeURIComponent(body)}`,
    );
    navigateToUrl(url.href);
  };
  const close = () => onClose();
  const actions = () => {
    const openIn = event.providerId !== appId && event.url && provider && (
      <Button onClick={() => navigateToUrl(event.url as string)}>
        {t.detail.openIn(provider.name)}
      </Button>
    );
    if (shared) {
      return (
        <>
          <Button
            variant="danger"
            onClick={() => {
              close();
              void operations.leave(event, account.id);
            }}
          >
            {t.detail.remove}
          </Button>
          {openIn}
          {editable ? (
            <>
              <Button onClick={close}>{t.common.close}</Button>
              <Button variant="ink" onClick={() => dialogs.editEvent(occurrence)}>
                {t.detail.edit}
              </Button>
            </>
          ) : (
            <Button onClick={close}>{t.common.close}</Button>
          )}
        </>
      );
    }
    if (!editable) {
      return (
        <>
          {organizer !== null && abilities.event(event, 'delete') && (
            <Button
              variant="danger"
              onClick={() => {
                close();
                dialogs.deleteEvent(occurrence);
              }}
            >
              {t.common.delete}
            </Button>
          )}
          {openIn}
          <Button onClick={close}>{t.common.close}</Button>
        </>
      );
    }
    return (
      <>
        <Button
          variant="danger"
          onClick={() => {
            close();
            dialogs.deleteEvent(occurrence);
          }}
        >
          {t.common.delete}
        </Button>
        {openIn}
        {addresses.length > 0 && launcher.data?.opens.includes('mailto') && (
          <Button onClick={mail}>{t.detail.sendEmail}</Button>
        )}
        <Button variant="ink" onClick={() => dialogs.editEvent(occurrence)}>
          {t.detail.edit}
        </Button>
      </>
    );
  };
  const calendarLine = () => {
    if (!calendar) return '';
    if (calendar.ownerId !== account.id) return t.detail.sharedBy(calendar.data.name, ownerName);
    const own = providerById(data.calendarProviders, calendar.providerId);
    return calendar.providerId !== appId && own
      ? t.detail.inSource(calendar.data.name, own.name)
      : calendar.data.name;
  };
  const note = () => {
    if (provider?.writable === false) return null;
    if (organizer !== null) return t.invitations.organizerOnly;
    if (shared) return t.detail.sharedAlone(ownerName);
    if (!editable) return t.detail.viewOnly;
    return wholeOnly ? t.detail.wholeOnly(source) : null;
  };

  const answered = (['accepted', 'declined', 'tentative', 'needs-action'] as const)
    .map((answer) => {
      const count = event.data.guests.filter((guest) => guest.answer === answer).length;
      const words = {
        accepted: t.invitations.accepted,
        declined: t.invitations.declined,
        tentative: t.invitations.tentative,
        'needs-action': t.invitations.waiting,
      };
      return count > 0 ? words[answer](count) : '';
    })
    .filter(Boolean)
    .join(', ');
  const facts = [
    organizer && {
      id: 'organizer',
      name: t.invitations.organizer,
      value: t.invitations.invitedBy(organizer.name ?? organizer.address),
    },
    { id: 'when', name: t.detail.when, value: sentenceOfTime(occurrence, locale, t.when) },
    event.data.location && {
      id: 'location',
      name: t.form.location,
      value: (
        <button
          type="button"
          className="hit min-h-11 text-left underline underline-offset-4"
          onClick={() => {
            void navigator.clipboard?.writeText(event.data.location as string);
            done({ message: t.toasts.addressCopied });
          }}
        >
          {event.data.location}
        </button>
      ),
    },
    event.data.guests.length > 0 && {
      id: 'guests',
      name: t.form.guests,
      value: (
        <div className="flex flex-wrap items-center gap-2">
          {event.data.guests.map((guest) => {
            const contact = contactOf(guest.address);
            const name = guest.name ?? (guest.address as string);
            return (
              <GuestChip
                key={guest.address ?? name}
                name={name}
                {...(organizer === null && { answer: guest.answer })}
                {...(contact?.url && { onOpen: () => navigateToUrl(contact.url as string) })}
              />
            );
          })}
          {organizer === null && answered && (
            <span className="w-full text-grey text-small">{answered}</span>
          )}
        </div>
      ),
    },
    series && {
      id: 'repeats',
      name: t.detail.repeats,
      value: event.data.recurrence
        ? describeRepeat(event.data.recurrence, locale, t)
        : t.detail.changedFromSeries,
    },
    (reminds || event.data.reminder !== null) && {
      id: 'reminder',
      name: t.form.reminder,
      value:
        reminds && !editable ? (
          <Select
            shape="pill"
            label={t.form.reminder}
            value={event.data.reminder ?? 'none'}
            options={REMINDERS.map((value) => ({ value, label: t.form.reminders[value] }))}
            onChange={(reminder) => void operations.remind(event, reminder)}
          />
        ) : (
          t.form.reminders[event.data.reminder ?? 'none']
        ),
    },
    event.data.description && {
      id: 'notes',
      name: t.form.notes,
      value: <Linked text={event.data.description} />,
    },
    shared
      ? { id: 'shared', name: t.detail.sharedByName, value: t.detail.thisEventOnly(ownerName) }
      : calendar && { id: 'calendar', name: t.form.calendar, value: calendarLine() },
  ].filter((fact) => !!fact);
  const line = note();

  return (
    <Dialog open wide onClose={close} title={event.data.title} actions={actions()}>
      <Facts facts={facts} />
      {organizer && abilities.event(event, 'respond') && (
        <AnswerControl
          event={event}
          occurrence={event.data.recurrence ? occurrence.at : undefined}
        />
      )}
      {untold && tell.asks(event) && (
        <Notice
          small
          tone="warning"
          action={{ label: t.invitations.send, onAct: () => void tell.send(event) }}
        >
          {t.invitations.untold}
        </Notice>
      )}
      {provider?.writable === false ? (
        <ReadOnlyNotice
          source={provider.name}
          onGrant={() => navigateToUrl(new URL(CORE_PROTOCOL_PATHS.sourcesPage, coreUrl).href)}
        />
      ) : (
        line && <p className="text-grey text-small">{line}</p>
      )}
    </Dialog>
  );
}
