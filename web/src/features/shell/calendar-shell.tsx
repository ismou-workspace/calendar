import { useMemo, useState } from 'react';
import { Outlet, useSearchParams } from 'react-router';
import { CALENDAR_WEB_PARAMS, parseEventAddress } from '../../app.paths';
import { useCalendarActions } from '../bar/use-calendar-context';
import { useQuickEvent } from '../bar/use-quick-event';
import { CalendarDialog } from '../calendars/calendar-dialog';
import { EventDetail } from '../events/event-detail';
import { EventDialog } from '../events/event-dialog';
import { type DialogData, useDialogData } from '../events/use-dialog-data';
import { useEventCommands } from '../events/use-event-commands';
import { TellProvider } from '../invitations/tell';
import type { EventOccurrence } from '../model/occurrences';
import { useReportDevice } from '../model/use-preferences';
import {
  type CalendarDialogs,
  CalendarDialogsContext,
  type NewEventPrefill,
} from './calendar-dialogs';
import { useAddressedDialog } from './use-addressed-dialog';

/** The event dialog open: a new one, or an occurrence being edited. */
type Editing =
  | { prefill?: NewEventPrefill | undefined; onClose?: (() => void) | undefined }
  | { occurrence: EventOccurrence };

/** Every page inside the dialogs the app opens: one of each, wherever it was asked from. */
export function CalendarShell() {
  return (
    <TellProvider>
      <Shell />
    </TellProvider>
  );
}

function Shell() {
  useReportDevice();
  const data = useDialogData();
  const commands = useEventCommands(data);
  const [editing, setEditing] = useState<Editing>();
  // `then` runs once the calendar asked for is made.
  const [creating, setCreating] = useState<{ then?: (() => void) | undefined }>();
  const [params, setParams] = useSearchParams();
  const address = parseEventAddress(params.get(CALENDAR_WEB_PARAMS.event));

  const dialogs: CalendarDialogs = {
    newEvent: (prefill, onClose) => setEditing({ prefill, onClose }),
    newCalendar: (then) => setCreating({ then }),
    editEvent: (occurrence) => setEditing({ occurrence }),
    duplicateEvent: commands.duplicate,
    exportEvent: commands.exportOne,
    shareEvent: commands.share,
    moveEvent: commands.move,
    deleteEvent: commands.remove,
  };
  // One object for the app's life, reading the latest render's functions.
  const [latest] = useState(() => ({ current: dialogs }));
  latest.current = dialogs;
  const stable = useMemo<CalendarDialogs>(
    () => ({
      newEvent: (...args) => latest.current.newEvent(...args),
      newCalendar: (...args) => latest.current.newCalendar(...args),
      editEvent: (...args) => latest.current.editEvent(...args),
      duplicateEvent: (...args) => latest.current.duplicateEvent(...args),
      exportEvent: (...args) => latest.current.exportEvent(...args),
      shareEvent: (...args) => latest.current.shareEvent(...args),
      moveEvent: (...args) => latest.current.moveEvent(...args),
      deleteEvent: (...args) => latest.current.deleteEvent(...args),
    }),
    [latest],
  );

  const closeDetail = () =>
    setParams(
      (current) => {
        const query = new URLSearchParams(current);
        query.delete(CALENDAR_WEB_PARAMS.event);
        query.delete(CALENDAR_WEB_PARAMS.start);
        return query;
      },
      { replace: true },
    );

  return (
    <CalendarDialogsContext.Provider value={stable}>
      <BarContext data={data} />
      <Addressed ready={data.ready} data={data} />
      <Outlet />
      {address && !editing && (
        <EventDetail
          key={params.get(CALENDAR_WEB_PARAMS.event)}
          address={address}
          start={params.get(CALENDAR_WEB_PARAMS.start)}
          onClose={closeDetail}
        />
      )}
      {editing && (
        <EventDialog
          {...('occurrence' in editing
            ? { editing: editing.occurrence }
            : { prefill: editing.prefill })}
          onClose={(saved) => {
            setEditing(undefined);
            if ('occurrence' in editing) {
              if (saved) closeDetail();
            } else editing.onClose?.();
          }}
          onCreateCalendar={() => stable.newCalendar()}
        />
      )}
      {creating && (
        <CalendarDialog
          target={{ kind: 'new' }}
          onClose={(created) => {
            setCreating(undefined);
            if (created) creating.then?.();
          }}
        />
      )}
      {commands.dialogs}
    </CalendarDialogsContext.Provider>
  );
}

function BarContext({ data }: { data: DialogData }) {
  useCalendarActions();
  useQuickEvent(data);
  return null;
}

function Addressed(props: Parameters<typeof useAddressedDialog>[0]) {
  useAddressedDialog(props);
  return null;
}
