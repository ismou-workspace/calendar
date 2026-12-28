import { callEntityOperationJson, entityTarget } from '@ismou-workspace/app-react';
import {
  CalendarEventSchema,
  EVENT_OPERATIONS,
  type EventResponse,
} from '@ismou-workspace/calendar-contracts';
import { entityResultSchema } from '@ismou-workspace/contracts';
import { Button, Dialog, Segments } from '@ismou-workspace/ui';
import { useState } from 'react';
import { useMessages } from '../../translations';
import { useRefreshEvents } from '../events/use-event-operations';
import type { EventEntity } from '../model/entities';
import { useFailure } from '../model/use-failure';

export type Reply = EventResponse['answer'];

/** Tells the organizer, by the event's provider, what the person answers. */
export function useRespond() {
  const refresh = useRefreshEvents();
  const fail = useFailure();
  return async (event: EventEntity, answer: Reply, occurrence?: string): Promise<boolean> => {
    try {
      await callEntityOperationJson(
        entityTarget(event),
        EVENT_OPERATIONS.respond,
        entityResultSchema(CalendarEventSchema),
        { body: { answer, ...(occurrence && { occurrence }) } satisfies EventResponse },
      );
    } catch (error) {
      fail(error);
      return false;
    }
    await refresh();
    return true;
  };
}

/** "Are you going?", on an invitation: for one day of a series, or all of it. */
export function AnswerControl({
  event,
  occurrence,
}: {
  event: EventEntity;
  /** The start of the day of a series; left out: a single event. */
  occurrence: string | undefined;
}) {
  const t = useMessages();
  const respond = useRespond();
  const [choosing, setChoosing] = useState<Reply>();
  const current = event.data.answer === 'needs-action' ? null : event.data.answer;
  const series = event.data.recurrence !== null && occurrence !== undefined;

  return (
    <div className="grid gap-2">
      <span>{t.invitations.going}</span>
      <Segments
        full
        label={t.invitations.going}
        value={(current ?? '') as Reply}
        options={[
          { value: 'accepted', label: t.invitations.yes },
          { value: 'tentative', label: t.invitations.maybe },
          { value: 'declined', label: t.invitations.no },
        ]}
        onChange={(answer) => {
          if (series) setChoosing(answer);
          else void respond(event, answer);
        }}
      />
      {choosing && (
        <Dialog
          open
          onClose={() => setChoosing(undefined)}
          title={t.invitations.going}
          actions={
            <>
              <Button
                onClick={() => {
                  setChoosing(undefined);
                  void respond(event, choosing, occurrence);
                }}
              >
                {t.invitations.thisOne}
              </Button>
              <Button
                variant="ink"
                onClick={() => {
                  setChoosing(undefined);
                  void respond(event, choosing);
                }}
              >
                {t.invitations.all}
              </Button>
            </>
          }
        />
      )}
    </div>
  );
}
