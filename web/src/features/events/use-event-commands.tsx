import {
  describeSourceMove,
  EntityShareDialog,
  entityKey,
  entityTarget,
  useGivenShares,
} from '@ismou-workspace/app-react';
import {
  type CalendarEventInput,
  EVENT_TYPE_ID,
  eventInputOf,
  eventType,
} from '@ismou-workspace/calendar-contracts';
import { useFormatLocale } from '@ismou-workspace/translations/react';
import { Button, Dialog } from '@ismou-workspace/ui';
import { type ReactNode, useState } from 'react';
import { useMessages } from '../../translations';
import { useRespond } from '../invitations/answer';
import { useTell } from '../invitations/tell';
import type { CalendarEntity, EventEntity } from '../model/entities';
import type { EventOccurrence } from '../model/occurrences';
import { providerById } from '../model/use-abilities';
import { useFailure } from '../model/use-failure';
import { fromWall } from '../time/zone';
import { defaultCalendar } from './event-dialog';
import { eventSavePlan } from './event-save';
import { exportEvents } from './export-event';
import { describeRepeat } from './repeat-words';
import type { DialogData } from './use-dialog-data';
import { useEventOperations } from './use-event-operations';

/** The event at the times of one of its occurrences, alone. */
function atOccurrence(occurrence: EventOccurrence, zone: string): CalendarEventInput {
  const { event } = occurrence;
  return {
    ...eventInputOf(event.data),
    start: fromWall(occurrence.start, zone).toISOString(),
    end: fromWall(occurrence.end, zone).toISOString(),
    recurrence: null,
  };
}

/** What an event's menu and detail do to it, with the questions they ask first. */
export function useEventCommands(data: DialogData): {
  duplicate: (occurrence: EventOccurrence) => void;
  exportOne: (event: EventEntity) => void;
  share: (event: EventEntity) => void;
  move: (occurrence: EventOccurrence, calendar: CalendarEntity) => void;
  remove: (occurrence: EventOccurrence) => void;
  dialogs: ReactNode;
} {
  const t = useMessages();
  const locale = useFormatLocale();
  const operations = useEventOperations(data.zone);
  const shares = useGivenShares(EVENT_TYPE_ID);
  const fail = useFailure();
  const [deleting, setDeleting] = useState<EventOccurrence>();
  const tell = useTell();
  const respond = useRespond();
  const [declining, setDeclining] = useState<{
    occurrence: EventOccurrence;
    day: string | undefined;
    run: () => Promise<void>;
  }>();
  const [sharing, setSharing] = useState<EventEntity>();
  const [moving, setMoving] = useState<{
    occurrence: EventOccurrence;
    calendar: CalendarEntity;
    lost: string[];
  }>();

  const calendarOf = (event: EventEntity) =>
    data.calendars.find(
      (one) => one.providerId === event.providerId && one.id === event.parent?.id,
    );
  const does = (event: EventEntity, operation: string) =>
    providerById(data.eventProviders, event.providerId)?.operations.includes(operation) === true;

  const duplicate = (occurrence: EventOccurrence) => {
    const current = calendarOf(occurrence.event);
    const writable = data.calendars.filter((one) => data.abilities.addEvents(one));
    const calendar = current && writable.includes(current) ? current : defaultCalendar(writable);
    if (!calendar) return;
    operations
      .add(
        calendar,
        atOccurrence(occurrence, data.zone),
        { trash: does(occurrence.event, 'trash') },
        t.toasts.duplicated,
      )
      .catch(fail);
  };

  const exportOne = (event: EventEntity) => {
    exportEvents(event.data.title, [event]).catch(fail);
  };

  const run = async (occurrence: EventOccurrence, calendar: CalendarEntity) => {
    const { event } = occurrence;
    const input = eventInputOf(event.data);
    const plan = eventSavePlan(event, calendar);
    try {
      if (plan.kind === 'update') {
        await operations.update(event, input, {
          parentId: plan.parentId,
          undoable: true,
          message: t.toasts.movedTo(calendar.data.name),
        });
      } else {
        await operations.moveAcross(event, calendar, input, {
          trash: does(event, 'trash'),
          from: calendarOf(event),
        });
      }
    } catch (error) {
      fail(error);
    }
  };

  const move = (occurrence: EventOccurrence, calendar: CalendarEntity) => {
    const { event } = occurrence;
    const lost =
      eventSavePlan(event, calendar).kind === 'recreate'
        ? describeSourceMove(eventType, event, {
            locale,
            shares: shares.has(entityKey(event)) ? t.deletion.moveShared : null,
          })
        : [];
    if (lost.length > 0) setMoving({ occurrence, calendar, lost });
    else void run(occurrence, calendar);
  };

  const trashes = (event: EventEntity) => does(event, 'trash');
  const drop = (event: EventEntity, whole: boolean) =>
    operations.remove(event, {
      trash: trashes(event),
      calendar: calendarOf(event),
      whole,
    });
  const dropOne = (event: EventEntity, at: string) =>
    operations.remove(event, { at, trash: false, calendar: calendarOf(event) });

  /** Deletes the event, or one day of its series: its guests, or its organizer, asked first. */
  const removeAsking = (occurrence: EventOccurrence, scope: 'one' | 'all' | 'single') => {
    const { event, at } = occurrence;
    const day = scope === 'one' ? at : undefined;
    const run = () => (day ? dropOne(event, day) : drop(event, scope === 'all'));
    const { organizer, answer } = event.data;
    if (organizer && (answer === 'accepted' || answer === 'needs-action')) {
      setDeclining({ occurrence, day, run });
      return;
    }
    // A provider without trash forgets the event before its guests could be told of it.
    if ((day || trashes(event)) && tell.beforeDelete(event, day, run)) return;
    void run();
  };

  const remove = (occurrence: EventOccurrence) => {
    if (occurrence.event.data.recurrence) setDeleting(occurrence);
    else removeAsking(occurrence, 'single');
  };

  const rule = deleting?.event.data.recurrence;
  const dialogs = (
    <>
      {deleting && rule && (
        <Dialog
          open
          onClose={() => setDeleting(undefined)}
          title={t.deletion.seriesTitle(deleting.event.data.title)}
          actions={
            <>
              <Button onClick={() => setDeleting(undefined)}>{t.deletion.keep}</Button>
              {data.abilities.event(deleting.event, 'delete-occurrence') && (
                <Button
                  onClick={() => {
                    setDeleting(undefined);
                    removeAsking(deleting, 'one');
                  }}
                >
                  {t.deletion.one}
                </Button>
              )}
              <Button
                variant="danger"
                onClick={() => {
                  setDeleting(undefined);
                  removeAsking(deleting, 'all');
                }}
              >
                {t.deletion.all}
              </Button>
            </>
          }
        >
          <p>{t.deletion.seriesText(describeRepeat(rule, locale, t))}</p>
        </Dialog>
      )}
      {declining && (
        <Dialog
          open
          onClose={() => setDeclining(undefined)}
          title={t.invitations.tellTitleNo(
            declining.occurrence.event.data.organizer?.name ??
              declining.occurrence.event.data.organizer?.address ??
              '',
          )}
          actions={
            <>
              <Button onClick={() => setDeclining(undefined)}>{t.common.cancel}</Button>
              <Button
                onClick={() => {
                  setDeclining(undefined);
                  void declining.run();
                }}
              >
                {t.invitations.justDelete}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setDeclining(undefined);
                  void respond(declining.occurrence.event, 'declined', declining.day).then(
                    (answered) => (answered ? declining.run() : undefined),
                  );
                }}
              >
                {t.invitations.declineAndDelete}
              </Button>
            </>
          }
        />
      )}
      {moving && (
        <Dialog
          open
          onClose={() => setMoving(undefined)}
          title={t.deletion.moveTitle(moving.calendar.data.name)}
          actions={
            <>
              <Button onClick={() => setMoving(undefined)}>{t.common.cancel}</Button>
              <Button
                variant="ink"
                onClick={() => {
                  setMoving(undefined);
                  void run(moving.occurrence, moving.calendar);
                }}
              >
                {t.deletion.move}
              </Button>
            </>
          }
        >
          {moving.lost.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </Dialog>
      )}
      {sharing && (
        <EntityShareDialog
          open
          onClose={() => setSharing(undefined)}
          title={t.deletion.shareTitle(sharing.data.title)}
          text={t.deletion.shareEventText}
          targets={[entityTarget(sharing)]}
          onLeft={() => void operations.refresh()}
        />
      )}
    </>
  );

  return { duplicate, exportOne, share: setSharing, move, remove, dialogs };
}
