import {
  callEntityOperationJson,
  entityTarget,
  useEntityHandlers,
  useUndoable,
} from '@ismou-workspace/app-react';
import {
  CALENDAR_INVITATION_TYPE_ID,
  EVENT_OPERATIONS,
  NotificationOutcomeSchema,
} from '@ismou-workspace/calendar-contracts';
import { Button, Dialog } from '@ismou-workspace/ui';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { useMessages } from '../../translations';
import type { CalendarEntity, EventEntity } from '../model/entities';
import { useCalendars } from '../model/use-calendars';
import { useFailure } from '../model/use-failure';

/** Telling guests by email, asked once the change is made. */
export interface Tell {
  /** After a save that left its guests untold: offers to send. */
  after: (event: EventEntity, isNew: boolean) => void;
  /** The same, asked from the detail. */
  send: (event: EventEntity) => Promise<void>;
  /** Runs `remove`, asking first whether the guests are told; `false` when not to ask. */
  beforeDelete: (
    event: EventEntity,
    occurrence: string | undefined,
    remove: () => Promise<void>,
  ) => boolean;
  /** Whether this calendar's guests are asked about. */
  asks: (event: EventEntity) => boolean;
}

const TellContext = createContext<Tell | null>(null);

export function useTell(): Tell {
  const tell = useContext(TellContext);
  if (!tell) throw new Error('Outside the invitations provider.');
  return tell;
}

type Asked =
  | { kind: 'after'; event: EventEntity; isNew: boolean }
  | {
      kind: 'delete';
      event: EventEntity;
      occurrence: string | undefined;
      remove: () => Promise<void>;
    };

export const calendarOfEvent = (event: EventEntity, calendars: readonly CalendarEntity[]) =>
  calendars.find((one) => one.providerId === event.providerId && one.id === event.parent?.id);

export function TellProvider({ children }: { children: ReactNode }) {
  const t = useMessages();
  const { calendars } = useCalendars();
  const handlers = useEntityHandlers(CALENDAR_INVITATION_TYPE_ID);
  const { done } = useUndoable();
  const fail = useFailure();
  const [asked, setAsked] = useState<Asked>();

  const tell = useMemo<Tell>(() => {
    const asks = (event: EventEntity) =>
      handlers.length > 0 &&
      event.data.organizer === null &&
      event.data.guests.length > 0 &&
      calendarOfEvent(event, calendars)?.data.invites === 'ask';
    const notify = async (event: EventEntity, occurrence?: string) => {
      await callEntityOperationJson(
        entityTarget(event),
        EVENT_OPERATIONS.notify,
        NotificationOutcomeSchema,
        { body: occurrence ? { occurrence } : {} },
      );
    };
    return {
      asks,
      after: (event, isNew) => {
        if (event.data.untold && asks(event)) setAsked({ kind: 'after', event, isNew });
      },
      send: async (event) => {
        try {
          await notify(event);
          done({ message: t.invitations.sent });
        } catch (error) {
          fail(error);
        }
      },
      beforeDelete: (event, occurrence, remove) => {
        if (!asks(event)) return false;
        setAsked({ kind: 'delete', event, occurrence, remove });
        return true;
      },
    };
  }, [handlers, calendars, done, fail, t]);

  const close = () => setAsked(undefined);
  const deleteAndTell = async (one: Extract<Asked, { kind: 'delete' }>) => {
    close();
    await one.remove();
    try {
      await callEntityOperationJson(
        entityTarget(one.event),
        EVENT_OPERATIONS.notify,
        NotificationOutcomeSchema,
        { body: one.occurrence ? { occurrence: one.occurrence } : {} },
      );
      done({ message: t.invitations.sent });
    } catch (error) {
      fail(error);
    }
  };

  return (
    <TellContext.Provider value={tell}>
      {children}
      {asked?.kind === 'after' && (
        <Dialog
          open
          onClose={close}
          title={t.invitations.tellTitle(asked.event.data.guests.length)}
          actions={
            <>
              <Button onClick={close}>{t.invitations.dontSend}</Button>
              <Button
                variant="ink"
                onClick={() => {
                  close();
                  void tell.send(asked.event);
                }}
              >
                {t.invitations.send}
              </Button>
            </>
          }
        >
          <p>{asked.isNew ? t.invitations.sendNew : t.invitations.sendChange}</p>
        </Dialog>
      )}
      {asked?.kind === 'delete' && (
        <Dialog
          open
          onClose={close}
          title={t.invitations.deleteTitle}
          actions={
            <>
              <Button onClick={close}>{t.deletion.keep}</Button>
              <Button
                onClick={() => {
                  close();
                  void asked.remove();
                }}
              >
                {t.invitations.deleteQuietly}
              </Button>
              <Button variant="danger" onClick={() => void deleteAndTell(asked)}>
                {t.invitations.deleteAndTell}
              </Button>
            </>
          }
        />
      )}
    </TellContext.Provider>
  );
}
