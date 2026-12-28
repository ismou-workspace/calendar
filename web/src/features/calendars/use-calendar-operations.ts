import {
  callEntityOperation,
  callEntityOperationJson,
  createEntity,
  deleteEntity,
  deleteEntityShare,
  entityOperationUrl,
  entityQueryKeys,
  entityTarget,
  updateEntity,
  useAppSession,
  useUndoable,
} from '@ismou-workspace/app-react';
import {
  AVAILABILITY_TYPE_ID,
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
  type CalendarInput,
  CalendarSchema,
  EVENT_TYPE_ID,
  ImportResultSchema,
  MAX_ICS_IMPORT_BYTES,
} from '@ismou-workspace/calendar-contracts';
import type { CalendarReference } from '@ismou-workspace/calendar-contracts/api';
import { ApiError, fetchResponse } from '@ismou-workspace/web-kit';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { CALENDAR_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { downloadCalendarFile } from '../events/export-event';
import type { AvailabilityEntity, CalendarEntity } from '../model/entities';
import { referenceKey, referenceOf } from '../model/use-calendars';
import { useFailure } from '../model/use-failure';
import { usePreferences, useSavePreferences } from '../model/use-preferences';

/** A row of the Calendars page. */
export type Listed = CalendarEntity | AvailabilityEntity;

/** Every write of calendars, and what of them shows. */
export function useCalendarOperations() {
  const t = useMessages();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { account } = useAppSession();
  const { preferences } = usePreferences();
  const save = useSavePreferences();
  const fail = useFailure();
  const { done } = useUndoable();

  return useMemo(() => {
    const refresh = () =>
      Promise.all(
        [CALENDAR_TYPE_ID, AVAILABILITY_TYPE_ID, EVENT_TYPE_ID].map((type) =>
          queryClient.invalidateQueries({ queryKey: entityQueryKeys.lists(type) }),
        ),
      );
    /** Runs a write, saying why it didn't go through. */
    const attempt = async (write: () => Promise<unknown>): Promise<boolean> => {
      try {
        await write();
      } catch (error) {
        fail(error);
        await refresh();
        return false;
      }
      await refresh();
      return true;
    };

    const create = async (providerId: string, input: CalendarInput) => {
      await createEntity({ type: CALENDAR_TYPE_ID, providerId, body: input }, CalendarSchema);
      await refresh();
      done({ message: t.calendars.created(input.name) });
    };

    const update = async (calendar: CalendarEntity, input: CalendarInput) => {
      await updateEntity(entityTarget(calendar), { body: input }, z.unknown());
      await refresh();
    };

    /** The reader's own colour, of what isn't theirs to change. */
    const personalize = async (one: Listed, color: CalendarInput['color']) => {
      await callEntityOperation(entityTarget(one), CALENDAR_OPERATIONS.personalize, {
        body: { color },
      });
      await refresh();
    };

    const trash = (calendar: CalendarEntity) =>
      attempt(async () => {
        await callEntityOperation(entityTarget(calendar), CALENDAR_OPERATIONS.trash);
        done({
          message: t.calendars.deletedWithEvents(calendar.data.name),
          undo: async () => {
            await callEntityOperation(entityTarget(calendar), CALENDAR_OPERATIONS.restore);
            await refresh();
          },
        });
      });

    const destroy = (calendar: CalendarEntity) =>
      attempt(async () => {
        await deleteEntity(entityTarget(calendar));
        done({ message: t.calendars.deletedWithEvents(calendar.data.name) });
      });

    /** Leaves a share: only its owner gives it back. */
    const leave = (one: Listed) =>
      attempt(async () => {
        await deleteEntityShare(entityTarget(one), account.id);
        done({ message: t.calendars.removedMine(one.data.name) });
      });

    /** Hides everything else, birthdays included, and goes to the week. */
    const showOnly = (
      kept: CalendarReference | 'birthdays',
      all: readonly Listed[],
      name: string,
    ) => {
      const before = { hidden: preferences.hidden, birthdays: preferences.birthdays };
      const key = kept === 'birthdays' ? '' : referenceKey(kept);
      const hidden = all.map(referenceOf).filter((one) => referenceKey(one) !== key);
      void save({ hidden, birthdays: kept === 'birthdays' }).catch(fail);
      navigate(CALENDAR_WEB_PATHS.week);
      done({
        message: t.calendars.showingOnly(name),
        undo: () => save(before),
      });
    };

    /** The whole calendar, every event with its series, as a file the server writes. */
    const exportCalendar = async (calendar: CalendarEntity) => {
      try {
        const url = entityOperationUrl(entityTarget(calendar), CALENDAR_OPERATIONS.export);
        const response = await fetchResponse(url, { accept: 'text/calendar' });
        await downloadCalendarFile(calendar.data.name, await response.blob());
      } catch (error) {
        fail(error);
      }
    };

    /** Brings an `.ics` in: says how it went, and takes back what it added. */
    const importFile = async (calendar: CalendarEntity, file: File) => {
      if (file.size > MAX_ICS_IMPORT_BYTES) {
        done({ message: t.importing.tooLarge });
        return;
      }
      const body = new FormData();
      body.append('file', file);
      try {
        const result = await callEntityOperationJson(
          entityTarget(calendar),
          CALENDAR_OPERATIONS.import,
          ImportResultSchema,
          { body },
        );
        await refresh();
        const words = t.importing.done(result.added, result.updated, result.skipped);
        done({
          message:
            result.simplified > 0
              ? `${words}. ${t.importing.simplified(result.simplified)}`
              : words,
          undo: async () => {
            await callEntityOperation(entityTarget(calendar), CALENDAR_OPERATIONS.undoImport, {
              body: { batch: result.batch },
            });
            await refresh();
          },
        });
      } catch (error) {
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 413) done({ message: t.importing.tooLarge });
        else if (status === 400) done({ message: t.importing.notCalendar });
        else fail(error);
      }
    };

    return {
      importFile,
      create,
      update,
      personalize,
      trash,
      destroy,
      leave,
      showOnly,
      exportCalendar,
      refresh,
    };
  }, [queryClient, navigate, account.id, preferences, save, fail, done, t]);
}
