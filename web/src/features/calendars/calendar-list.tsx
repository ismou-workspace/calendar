import {
  entityKey,
  useAppSession,
  useDirectoryAccounts,
  useGivenShares,
} from '@ismou-workspace/app-react';
import {
  AVAILABILITY_TYPE_ID,
  CALENDAR_TYPE_ID,
  EVENT_TYPE_ID,
  expandOccurrences,
} from '@ismou-workspace/calendar-contracts';
import { CORE_PROTOCOL_PATHS } from '@ismou-workspace/contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import {
  Badge,
  Button,
  Dialog,
  GroupTitle,
  List,
  type MenuItem,
  Row,
  Surface,
  useFilePicker,
} from '@ismou-workspace/ui';
import { navigateToUrl } from '@ismou-workspace/web-kit';
import {
  AddressBookIcon,
  CalendarBlankIcon,
  ClockIcon,
  DownloadSimpleIcon,
  EyeIcon,
  GiftIcon,
  PaletteIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  UploadSimpleIcon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from '@phosphor-icons/react';
import { addDays } from 'date-fns';
import { type ReactNode, useRef, useState } from 'react';
import { useMessages } from '../../translations';
import { useOpenOccurrence } from '../events/use-open-event';
import type { CalendarEntity, EventEntity } from '../model/entities';
import { calendarKeyOf, eventOccurrence } from '../model/occurrences';
import { providerById, useAbilities } from '../model/use-abilities';
import type { CalendarData } from '../model/use-calendar-data';
import { referenceKey, referenceOf } from '../model/use-calendars';
import { useFailure } from '../model/use-failure';
import { useSavePreferences } from '../model/use-preferences';
import { useToggleShown } from '../model/use-toggle-shown';
import { useCalendarDialogs } from '../shell/calendar-dialogs';
import { dayTitle } from '../views/calendar-range';
import { CalendarDialog, type CalendarDialogTarget } from './calendar-dialog';
import { CalendarRow } from './calendar-row';
import { CalendarShareDialog } from './calendar-share-dialog';
import { type Listed, useCalendarOperations } from './use-calendar-operations';

/** Asked before what can't be undone. */
type Asked = { kind: 'delete' | 'remove'; one: Listed };

/** How far "to come" looks. */
const COMING_DAYS = 100;

/** The series of each calendar with an occurrence to come, once each. */
function comingByCalendar(events: readonly EventEntity[], from: Date) {
  const range = { from, to: addDays(from, COMING_DAYS) };
  const counts = new Map<string, Set<string>>();
  for (const event of events) {
    const key = calendarKeyOf(event);
    if (!key || expandOccurrences(event.data, range).length === 0) continue;
    const series = counts.get(key) ?? new Set();
    counts.set(key, series.add(event.data.series?.id ?? event.id));
  }
  return counts;
}

/** Every calendar, grouped by where it comes from, each with its switch and its menu. */
export function CalendarList({ data }: { data: CalendarData }) {
  const t = useMessages();
  const locale = useLocale();
  const { appId, account, coreUrl } = useAppSession();
  const abilities = useAbilities(data.calendarProviders, data.eventProviders);
  const operations = useCalendarOperations();
  const toggle = useToggleShown();
  const save = useSavePreferences();
  const fail = useFailure();
  const open = useOpenOccurrence();
  const [editing, setEditing] = useState<CalendarDialogTarget>();
  const [sharing, setSharing] = useState<CalendarEntity>();
  const [asked, setAsked] = useState<Asked>();
  // The calendar the file picker was opened for.
  const importing = useRef<CalendarEntity>(undefined);
  const picker = useFilePicker({
    accept: '.ics',
    multiple: false,
    onPick: ([picked]) => {
      if (picked && importing.current) {
        void operations.importFile(importing.current, picked.file);
      }
    },
  });
  const shares = useGivenShares(CALENDAR_TYPE_ID);
  const busyShares = useGivenShares(AVAILABILITY_TYPE_ID);

  const all: Listed[] = [...data.calendars, ...data.availabilities];
  const now = new Date();
  const coming = comingByCalendar(data.events, now);
  const own = data.calendars.filter((one) => one.ownerId === account.id);
  const received: Listed[] = [
    ...data.calendars.filter((one) => one.ownerId !== account.id),
    ...data.availabilities,
  ];
  const orphans = data.events.filter((event) => {
    const key = calendarKeyOf(event);
    return event.access.via?.type === EVENT_TYPE_ID && !(key && data.byKey.has(key));
  });
  const owners = useDirectoryAccounts([...received, ...orphans].map((one) => one.ownerId));
  const dialogs = useCalendarDialogs();
  const ownerName = (id: string) => owners.get(id)?.name ?? t.detail.someone;

  const change = (one: Listed) => ({
    shown: !data.hidden.has(referenceKey(referenceOf(one))),
    onShown: () => toggle(referenceOf(one)),
  });
  const showOnly = (one: Listed): MenuItem => ({
    id: 'only',
    label: t.calendars.showOnly,
    icon: EyeIcon,
    onSelect: () => operations.showOnly(referenceOf(one), all, one.data.name),
  });
  const colour = (one: Listed): MenuItem => ({
    id: 'colour',
    label: t.calendars.colour,
    icon: PaletteIcon,
    onSelect: () => setEditing({ kind: 'colour', calendar: one }),
  });
  const exportItem = (calendar: CalendarEntity): MenuItem => ({
    id: 'export',
    label: t.menu.export,
    icon: DownloadSimpleIcon,
    onSelect: () => void operations.exportCalendar(calendar),
  });

  const menuOf = (one: Listed): MenuItem[] => {
    const only = showOnly(one);
    const busy = one.type === AVAILABILITY_TYPE_ID;
    const calendar = one as CalendarEntity;
    const provider = providerById(data.calendarProviders, one.providerId);
    const personalize = busy
      ? abilities.availability(one as never, 'personalize')
      : abilities.calendar(calendar, 'personalize');
    if (provider?.writable === false) {
      return [
        only,
        ...(personalize ? [colour(one)] : []),
        { heading: t.calendars.readOnly },
        {
          id: 'permissions',
          label: t.calendars.changePermissions,
          icon: EyeIcon,
          onSelect: () => navigateToUrl(new URL(CORE_PROTOCOL_PATHS.sourcesPage, coreUrl).href),
        },
      ];
    }
    const edit: MenuItem[] =
      !busy && abilities.calendar(calendar, 'update')
        ? [
            {
              id: 'edit',
              label: t.calendars.edit,
              icon: PencilSimpleIcon,
              onSelect: () => setEditing({ kind: 'edit', calendar }),
            },
          ]
        : [];
    const share: MenuItem = {
      id: 'share',
      label: t.menu.share,
      icon: UserPlusIcon,
      onSelect: () => setSharing(calendar),
    };
    if (one.ownerId === account.id) {
      return [
        only,
        ...edit,
        ...(abilities.share(calendar) ? [share] : []),
        ...(abilities.calendar(calendar, 'import')
          ? [
              {
                id: 'import',
                label: t.importing.import,
                icon: UploadSimpleIcon,
                onSelect: () => {
                  importing.current = calendar;
                  picker.open();
                },
              },
            ]
          : []),
        exportItem(calendar),
        ...(abilities.calendar(calendar, 'delete')
          ? [
              'line' as const,
              {
                id: 'delete',
                label: t.common.delete,
                icon: TrashIcon,
                danger: true,
                onSelect: () => {
                  if (provider?.operations.includes('trash')) void operations.trash(calendar);
                  else setAsked({ kind: 'delete', one });
                },
              },
            ]
          : []),
      ];
    }
    const canShare = !busy && abilities.share(calendar);
    return [
      only,
      ...(personalize ? [colour(one)] : []),
      ...edit,
      ...(canShare ? [share] : []),
      ...(busy
        ? []
        : [
            exportItem(calendar),
            ...(canShare
              ? []
              : [
                  {
                    id: 'who',
                    label: t.calendars.whoHasAccess,
                    icon: UsersIcon,
                    onSelect: () => setSharing(calendar),
                  },
                ]),
          ]),
      {
        id: 'remove',
        label: t.calendars.removeMine,
        icon: XIcon,
        danger: true,
        onSelect: () => setAsked({ kind: 'remove', one }),
      },
    ];
  };

  const lineOfOwn = (calendar: CalendarEntity) =>
    t.calendars.eventCount(coming.get(entityKey(calendar))?.size ?? 0);
  const lineOfReceived = (one: Listed) => {
    const shared = t.calendars.sharedBy(ownerName(one.ownerId));
    if (one.type === AVAILABILITY_TYPE_ID) return `${shared}, ${t.calendars.busyTimesOnly}`;
    return abilities.addEvents(one as CalendarEntity)
      ? shared
      : `${shared}, ${t.calendars.viewOnly}`;
  };
  const row = (one: Listed, line: string) => (
    <CalendarRow
      key={`${one.type} ${entityKey(one)}`}
      name={one.data.name}
      line={line}
      icon={one.type === AVAILABILITY_TYPE_ID ? ClockIcon : CalendarBlankIcon}
      tint={one.data.color}
      faces={[...(shares.get(entityKey(one)) ?? []), ...(busyShares.get(entityKey(one)) ?? [])]}
      {...change(one)}
      menu={menuOf(one)}
    />
  );

  const contactProvider = data.contacts.providers[0];
  const birthdays = data.contacts.canRead && (
    <CalendarRow
      key="birthdays"
      name={t.calendars.birthdays}
      line={t.calendars.fromContacts}
      icon={GiftIcon}
      tint={data.preferences.birthdaysColor}
      shown={data.preferences.birthdays}
      onShown={() => void save({ birthdays: !data.preferences.birthdays }).catch(fail)}
      menu={[
        {
          id: 'only',
          label: t.calendars.showOnly,
          icon: EyeIcon,
          onSelect: () => operations.showOnly('birthdays', all, t.calendars.birthdays),
        },
        {
          id: 'colour',
          label: t.calendars.colour,
          icon: PaletteIcon,
          onSelect: () => setEditing({ kind: 'birthdays' }),
        },
        ...(contactProvider
          ? [
              {
                id: 'contacts',
                label: t.calendars.openContacts,
                icon: AddressBookIcon,
                onSelect: () => navigateToUrl(contactProvider.url),
              },
            ]
          : []),
      ]}
    />
  );

  // The other providers that hold calendars of the account's own.
  const elsewhere = [...new Set(own.map((one) => one.providerId))].filter((id) => id !== appId);
  const home = own.filter((one) => one.providerId === appId);
  const elsewhereExists = data.calendars.some((one) => one.providerId !== appId);

  return (
    <div className="max-w-[560px]">
      {(home.length > 0 || birthdays) && (
        <>
          <GroupTitle>{elsewhereExists ? t.calendars.onServer : t.calendars.yours}</GroupTitle>
          <Card>
            {home.map((one) => row(one, lineOfOwn(one)))}
            {birthdays}
          </Card>
        </>
      )}
      {elsewhere.map((id) => {
        const provider = providerById(data.calendarProviders, id);
        return (
          <div key={id}>
            <GroupTitle>
              {provider?.name ?? id}
              {provider?.writable === false && (
                <Badge className="ml-3">{t.calendars.readOnly}</Badge>
              )}
            </GroupTitle>
            <Card>
              {own.filter((one) => one.providerId === id).map((one) => row(one, lineOfOwn(one)))}
            </Card>
          </div>
        );
      })}
      {received.length > 0 && (
        <>
          <GroupTitle>{t.calendars.shared}</GroupTitle>
          <Card>{received.map((one) => row(one, lineOfReceived(one)))}</Card>
        </>
      )}
      {orphans.length > 0 && (
        <>
          <GroupTitle>{t.calendars.orphans}</GroupTitle>
          <List>
            {orphans.map((event) => {
              const owner = owners.get(event.ownerId);
              const time = expandOccurrences(event.data, {
                from: now,
                to: addDays(now, COMING_DAYS),
              })[0] ?? { start: new Date(event.data.start), end: new Date(event.data.end) };
              const occurrence = eventOccurrence(event, time, undefined, data.zone);
              const can = abilities.event(event, 'update')
                ? t.calendars.youCanEdit
                : t.calendars.viewOnly;
              return (
                <Row
                  key={entityKey(event)}
                  media={{ person: { name: ownerName(event.ownerId), ...avatarOf(owner) } }}
                  title={event.data.title}
                  detail={`${t.calendars.sharedBy(ownerName(event.ownerId))}, ${can}`}
                  end={dayTitle(occurrence.start, locale)}
                  onOpen={() => open(occurrence)}
                />
              );
            })}
          </List>
        </>
      )}
      <Button variant="white" className="mt-4" onClick={() => dialogs.newCalendar()}>
        <PlusIcon weight="bold" aria-hidden />
        {t.calendars.newTitle}
      </Button>
      {picker.input}
      {editing && <CalendarDialog target={editing} onClose={() => setEditing(undefined)} />}
      {sharing && (
        <CalendarShareDialog
          calendar={sharing}
          availabilityProviders={data.availabilityProviders}
          onClose={() => setSharing(undefined)}
          onLeft={() => {
            setSharing(undefined);
            void operations.refresh();
          }}
        />
      )}
      {asked && (
        <Dialog
          open
          onClose={() => setAsked(undefined)}
          title={
            asked.kind === 'delete'
              ? t.calendars.deleteTitle(asked.one.data.name)
              : t.calendars.removeTitle(asked.one.data.name)
          }
          actions={
            <>
              <Button onClick={() => setAsked(undefined)}>{t.deletion.keep}</Button>
              <Button
                variant="danger"
                onClick={() => {
                  setAsked(undefined);
                  if (asked.kind === 'delete') {
                    void operations.destroy(asked.one as CalendarEntity);
                  } else void operations.leave(asked.one);
                }}
              >
                {asked.kind === 'delete' ? t.common.delete : t.detail.remove}
              </Button>
            </>
          }
        >
          <p>
            {asked.kind === 'delete'
              ? t.calendars.deleteText
              : t.calendars.removeText(ownerName(asked.one.ownerId))}
          </p>
        </Dialog>
      )}
    </div>
  );
}

/** A white card of rows, as the settings groups are. */
function Card({ children }: { children: ReactNode }) {
  return (
    <Surface elevation="rest" padding="rows">
      <List>{children}</List>
    </Surface>
  );
}

function avatarOf(account: ReturnType<ReturnType<typeof useDirectoryAccounts>['get']>) {
  if (!account) return {};
  return account.avatar.kind === 'file'
    ? { photo: account.avatar.url }
    : { seed: account.avatar.seed };
}
