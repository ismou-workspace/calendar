import type { EventEntity } from '../model/entities';

/** The event, its series whole, as a `.ics` file the browser saves. */
export async function exportEvents(name: string, events: readonly EventEntity[]) {
  const { icsFileName, icsOf } = await import('@ismou-workspace/calendar-contracts/ics');
  const text = icsOf(
    { name },
    events.map(({ id, data, updatedAt }) => ({ id, event: data, updatedAt })),
  );
  download(icsFileName(name), new Blob([text], { type: 'text/calendar' }));
}

/** A calendar's file, as the server wrote it, named as the calendar's `.ics`. */
export async function downloadCalendarFile(name: string, file: Blob) {
  const { icsFileName } = await import('@ismou-workspace/calendar-contracts/ics');
  download(icsFileName(name), file);
}

export function download(name: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
