import {
  entityKey,
  useAppSession,
  useDirectoryAccounts,
  useHasPermission,
} from '@ismou-workspace/app-react';
import {
  AppLogo,
  Button,
  ColorDot,
  EntityMenu,
  type EntityMenuAction,
  EntityMenuButton,
  ErrorAlert,
  InlineIdentity,
  MiniMonth,
  SidebarNav,
  SidebarNavItem,
  SidebarNavNote,
  SidebarNavSection,
} from '@ismou-workspace/ui';
import {
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  UsersThreeIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useMessages } from '../../translations';
import { BIRTHDAYS_COLOR, BIRTHDAYS_KEY, type CalendarEntity } from '../events/occurrences';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import { useCalendarLocation } from '../views/use-calendar-location';
import { type CalendarGroup, groupCalendars } from './calendar-groups';

/** The menu of a calendar: only what its provider implements and the account's access allows. */
function useCalendarActions(calendar: CalendarEntity): EntityMenuAction[] {
  const t = useMessages();
  const canSeeShares = useHasPermission('directory:read');
  const { abilities, open } = useCalendarWorkspace();
  const actions: EntityMenuAction[] = [];
  if (abilities.calendar(calendar, 'update')) {
    actions.push({
      id: 'edit',
      label: t.common.edit,
      icon: <PencilSimpleIcon />,
      onSelect: () => open({ kind: 'edit-calendar', calendar }),
    });
  }
  const canShare = abilities.shareCalendar(calendar);
  if (canShare || canSeeShares) {
    actions.push({
      id: 'share',
      label: canShare ? t.common.share : t.calendars.whoHasAccess,
      icon: <UsersThreeIcon />,
      onSelect: () => open({ kind: 'share-calendar', calendar }),
    });
  }
  if (abilities.calendar(calendar, 'delete')) {
    actions.push({
      id: 'delete',
      label: t.common.delete,
      icon: <TrashIcon />,
      destructive: true,
      onSelect: () => open({ kind: 'delete-calendar', calendar }),
    });
  }
  return actions;
}

/** One calendar: clicking it shows or hides its events; its menu edits it. */
function CalendarItem({ calendar, owner }: { calendar: CalendarEntity; owner?: string }) {
  const t = useMessages().calendars;
  const { account } = useAppSession();
  const { hidden, toggleHidden } = useCalendarWorkspace();
  const actions = useCalendarActions(calendar);
  const key = entityKey(calendar);
  const shown = !hidden.has(key);
  const { name, color } = calendar.data;
  const shared = calendar.ownerId !== account.id;
  return (
    <EntityMenu label={t.actionsFor(name)} actions={actions}>
      <SidebarNavItem
        icon={<ColorDot color={color} hollow={!shown} />}
        aria-pressed={shown}
        title={shown ? t.hide(name) : t.show(name)}
        onClick={() => toggleHidden(key)}
        badge={shared ? <UsersThreeIcon /> : undefined}
        badgeLabel={shared ? (owner ? t.sharedBy(owner) : t.sharedWithYou) : undefined}
        action={actions.length > 0 ? <EntityMenuButton size="icon-xs" /> : undefined}
      >
        <span className="truncate">{name}</span>
      </SidebarNavItem>
    </EntityMenu>
  );
}

/** Others' calendars shared with the account, at every provider, each with its owner. */
function SharedCalendarsSection({
  calendars,
  owners,
}: {
  calendars: readonly CalendarEntity[];
  owners: ReadonlyMap<string, { name: string }>;
}) {
  const t = useMessages().calendars;
  return (
    <SidebarNavSection label={t.shared}>
      {calendars.map((calendar) => (
        <CalendarItem
          key={entityKey(calendar)}
          calendar={calendar}
          owner={owners.get(calendar.ownerId)?.name}
        />
      ))}
    </SidebarNavSection>
  );
}

/**
 * One provider's calendars of the account's own. `headed` (several providers): under the
 * provider's logo and name; otherwise under "My calendars", the provider going without saying.
 */
function CalendarGroupSection({ group, headed }: { group: CalendarGroup; headed: boolean }) {
  const t = useMessages().calendars;
  const { abilities, open } = useCalendarWorkspace();
  const { provider, own } = group;
  const newLabel = headed ? t.newIn(provider.name) : t.form.createTitle;
  return (
    <SidebarNavSection
      label={
        headed ? (
          <InlineIdentity
            media={<AppLogo src={provider.iconUrl} name={provider.name} size="inline" />}
          >
            {provider.name}
          </InlineIdentity>
        ) : (
          t.mine
        )
      }
      action={
        abilities.createCalendarAt(provider) && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={newLabel}
            title={newLabel}
            onClick={() => open({ kind: 'new-calendar', providerId: provider.id })}
          >
            <PlusIcon />
          </Button>
        )
      }
    >
      {own.map((calendar) => (
        <CalendarItem key={entityKey(calendar)} calendar={calendar} />
      ))}
      {!provider.available && (
        <SidebarNavNote icon={<WarningIcon />}>{t.unavailable}</SidebarNavNote>
      )}
      {provider.available && own.length === 0 && <SidebarNavNote>{t.empty}</SidebarNavNote>}
    </SidebarNavSection>
  );
}

/**
 * The sidebar: a small month to jump to a day, the calendars others shared with the account (at
 * every provider), then its own by provider, and the birthdays of its contacts. Each can be
 * shown or hidden.
 */
export function CalendarsNavigation() {
  const t = useMessages().calendars;
  const { account, appId } = useAppSession();
  const { date, go } = useCalendarLocation();
  const { calendarList, calendarError, birthdays, hidden, toggleHidden } = useCalendarWorkspace();
  const [month, setMonth] = useState(date);
  // The small month follows the views' date.
  useEffect(() => setMonth(date), [date]);

  const groups = useMemo(
    () => calendarList && groupCalendars(calendarList, account.id, appId),
    [calendarList, account.id, appId],
  );
  const owners = useDirectoryAccounts(groups?.shared.map((calendar) => calendar.ownerId) ?? []);
  const birthdaysShown = !hidden.has(BIRTHDAYS_KEY);

  return (
    <SidebarNav label={t.navigation}>
      <MiniMonth
        month={month}
        onMonthChange={setMonth}
        selected={date}
        onSelect={(day) => go({ date: day })}
      />
      <ErrorAlert title={t.loadFailed} error={calendarList ? null : calendarError} />
      {groups && groups.shared.length > 0 && (
        <SharedCalendarsSection calendars={groups.shared} owners={owners} />
      )}
      {groups?.providers.map((group) => (
        <CalendarGroupSection
          key={group.provider.id}
          group={group}
          headed={groups.providers.length > 1}
        />
      ))}
      {/* The birthdays of the account's contacts: once it has contacts to read. */}
      {birthdays.status === 'available' && (
        <SidebarNavSection label={t.other}>
          <SidebarNavItem
            icon={<ColorDot color={BIRTHDAYS_COLOR} hollow={!birthdaysShown} />}
            aria-pressed={birthdaysShown}
            title={birthdaysShown ? t.hideBirthdays : t.showBirthdays}
            onClick={() => toggleHidden(BIRTHDAYS_KEY)}
          >
            {t.birthdays}
          </SidebarNavItem>
        </SidebarNavSection>
      )}
    </SidebarNav>
  );
}
