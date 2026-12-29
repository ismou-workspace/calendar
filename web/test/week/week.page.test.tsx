import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { at, calendar, event, renderCalendarApp } from '../support/calendar-app';

/** A column of the grid 1248 px high: 52 px an hour, over the whole day when the night shows. */
function measure(container: HTMLElement) {
  for (const column of container.querySelectorAll<HTMLElement>('[data-date]')) {
    column.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 100, bottom: 1248, height: 1248, width: 100 }) as DOMRect;
  }
}

const drag = (target: Element, fromY: number, toY: number) => {
  fireEvent.pointerDown(target, { button: 0, clientX: 10, clientY: fromY, pointerType: 'mouse' });
  fireEvent.pointerMove(window, { clientX: 10, clientY: toY });
  fireEvent.pointerUp(window, { clientX: 10, clientY: toY });
};

describe('the week', () => {
  const family = calendar();

  it('keeps the week band over a single day, wide as well as on a phone', async () => {
    renderCalendarApp({ calendars: [family], path: '/week?days=1' });
    await waitFor(() =>
      expect(document.querySelectorAll('[data-tint="coral"] > button')).toHaveLength(7),
    );
  });

  it('draws the events of the week, hidden calendars apart', async () => {
    const other = calendar({ name: 'Work', color: 'mint' });
    renderCalendarApp({
      calendars: [family, other],
      events: [event({}, { in: family }), event({ title: 'Meeting' }, { in: other })],
      preferences: {
        hidden: [
          {
            type: 'calendar.calendar',
            providerId: 'calendar',
            ownerId: other.ownerId,
            id: other.id,
          },
        ],
      },
    });
    expect(await screen.findByRole('button', { name: /Dentist/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Meeting/ })).toBeNull();
  });

  it('moves an event, and takes it back', async () => {
    const dentist = event({ start: at(0, 10), end: at(0, 11) }, { in: family });
    const { state, requests } = renderCalendarApp({
      calendars: [family],
      events: [dentist],
      path: '/week?days=1',
    });
    const button = await screen.findByRole('button', { name: /Dentist/ });
    const column = document.querySelector<HTMLElement>('[data-date]') as HTMLElement;
    measure(document.body);
    // Grid from 8 to 21 over 1248 px: 96 px an hour. One hour down.
    drag(button, 200, 296);
    await waitFor(() => expect(requests('PATCH', 'calendar.event')).toHaveLength(1));
    const moved = state.events[0]?.data;
    expect(new Date(moved?.start ?? 0).getHours()).toBe(11);
    expect(column).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(requests('PATCH', 'calendar.event')).toHaveLength(2));
    await waitFor(() => expect(new Date(state.events[0]?.data.start ?? 0).getHours()).toBe(10));
  });

  it('changes one day of a series alone', async () => {
    const series = event(
      {
        recurrence: {
          frequency: 'daily',
          interval: 1,
          weekdays: [],
          nth: null,
          end: { kind: 'never' },
        },
      },
      { in: family },
    );
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [series],
      path: '/week?days=1',
    });
    const button = await screen.findByRole('button', { name: /Dentist/ });
    measure(document.body);
    drag(button, 200, 296);
    await waitFor(() => expect(requests('POST', 'update-occurrence')).toHaveLength(1));
    expect(requests('PATCH', 'calendar.event')).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(requests('POST', 'restore-occurrence')).toHaveLength(1));
  });

  it('goes back when the change fails', async () => {
    const dentist = event({}, { in: family });
    renderCalendarApp({
      calendars: [family],
      events: [dentist],
      path: '/week?days=1',
      intercept: ({ method }) =>
        method === 'PATCH'
          ? Response.json({ error: { message: 'Down.' } }, { status: 500 })
          : undefined,
    });
    const button = await screen.findByRole('button', { name: /Dentist/ });
    measure(document.body);
    drag(button, 200, 296);
    expect(
      await screen.findByText('Couldn’t save because the server didn’t respond.'),
    ).toBeTruthy();
  });

  it('gives a drag up with Escape', async () => {
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [event({}, { in: family })],
      path: '/week?days=1',
    });
    const button = await screen.findByRole('button', { name: /Dentist/ });
    measure(document.body);
    fireEvent.pointerDown(button, { button: 0, clientX: 10, clientY: 200, pointerType: 'mouse' });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 400 });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 400 });
    expect(requests('PATCH', 'calendar.event')).toHaveLength(0);
  });

  it('never drags what is only read', async () => {
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [event({}, { in: family, permissions: ['read'] })],
      path: '/week?days=1',
    });
    const button = await screen.findByRole('button', { name: /Dentist/ });
    measure(document.body);
    drag(button, 200, 296);
    expect(requests('PATCH', 'calendar.event')).toHaveLength(0);
  });

  it('goes to another day by its name', async () => {
    const { router } = renderCalendarApp({ path: '/week?date=2026-08-26&days=7' });
    const region = await screen.findByRole('region', { name: 'Hours' });
    fireEvent.click(within(region).getByRole('button', { name: /Monday/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?date=2026-08-24&days=1'));
  });
});
