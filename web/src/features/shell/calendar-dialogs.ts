import { createContext, useContext } from 'react';
import type { CalendarEntity, EventEntity } from '../model/entities';
import type { EventOccurrence } from '../model/occurrences';

/** What the New event dialog opens with, as a gesture, a link or a phrase gives it. */
export interface NewEventPrefill {
  title?: string;
  /** Wall-clock of the display zone. */
  start?: Date;
  end?: Date;
  allDay?: boolean;
  guests?: { name: string | null; address: string | null }[];
}

/** The dialogs every page opens, drawn once by the shell. */
export interface CalendarDialogs {
  newEvent: (prefill?: NewEventPrefill, onClose?: () => void) => void;
  newCalendar: (then?: () => void) => void;
  editEvent: (occurrence: EventOccurrence) => void;
  duplicateEvent: (occurrence: EventOccurrence) => void;
  exportEvent: (event: EventEntity) => void;
  shareEvent: (event: EventEntity) => void;
  moveEvent: (occurrence: EventOccurrence, calendar: CalendarEntity) => void;
  /** At once, with Undo; a series asks which days first. */
  deleteEvent: (occurrence: EventOccurrence) => void;
}

export const CalendarDialogsContext = createContext<CalendarDialogs | null>(null);

export function useCalendarDialogs(): CalendarDialogs {
  const dialogs = useContext(CalendarDialogsContext);
  if (!dialogs) throw new Error('Outside the calendar shell.');
  return dialogs;
}
