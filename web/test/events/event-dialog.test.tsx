import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatEventAddress } from '../../src/app.paths';
import { at, calendar, event, provider, renderCalendarApp } from '../support/calendar-app';

const family = calendar();

const dialog = async (name: string | RegExp) => within(await screen.findByRole('dialog', { name }));

const title = (form: ReturnType<typeof within>) => form.getByLabelText('Title');

describe('New event', () => {
  it('opens from its address and adds, with Undo', async () => {
    const { state, router } = renderCalendarApp({
      calendars: [family],
      path: '/new?date=2030-03-04&time=16:00',
    });
    const form = await dialog('New event');
    fireEvent.change(title(form), { target: { value: 'Lunch' } });
    fireEvent.click(form.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(state.events).toHaveLength(1));
    const added = state.events[0]?.data;
    expect(new Date(added?.start ?? 0).getHours()).toBe(16);
    expect(added?.title).toBe('Lunch');
    await waitFor(() => expect(router.state.location.search).toBe('?date=2030-03-04'));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(state.events).toHaveLength(0));
  });

  it('picks the calendar among pills, each with its colour dot', async () => {
    renderCalendarApp({
      calendars: [family, calendar({ name: 'Work', color: 'mint' })],
      path: '/new?date=2030-03-04&time=16:00',
    });
    const form = await dialog('New event');
    const pills = form.getByRole('group', { name: 'Calendar' });
    const work = within(pills).getByRole('button', { name: 'Work' });
    expect(work.querySelector('[data-tint="mint"]')).toBeTruthy();
    expect(work.getAttribute('aria-pressed')).toBe('false');
  });

  it('asks for a title, an end after the start, and nothing is sent', async () => {
    const { requests } = renderCalendarApp({
      calendars: [family],
      path: '/new?date=2030-03-04&time=16:00',
    });
    const form = await dialog('New event');
    fireEvent.change(form.getByLabelText('End time'), { target: { value: '15:00' } });
    fireEvent.click(form.getByRole('button', { name: 'Add' }));
    expect(await form.findByText('Enter a title.')).toBeTruthy();
    expect(form.getByText('The end time must be after the start time.')).toBeTruthy();
    expect(requests('POST', 'calendar.event')).toHaveLength(0);
  });

  it('offers a calendar first when there is none', async () => {
    renderCalendarApp({ calendars: [], path: '/new' });
    const none = await dialog('Create a calendar first');
    expect(none.getByRole('button', { name: 'Create a calendar' })).toBeTruthy();
  });
});

describe('Edit event', () => {
  const start = at(0, 10);
  const weekday = (date: Date) => new Intl.DateTimeFormat('en', { weekday: 'long' }).format(date);

  it('shifts the weekdays of all events with the start', async () => {
    const series = event(
      {
        start,
        end: at(0, 11),
        recurrence: {
          frequency: 'weekly',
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
      path: `/week?event=${encodeURIComponent(formatEventAddress(series))}&start=${start}`,
    });
    fireEvent.click((await dialog('Dentist')).getByRole('button', { name: 'Edit' }));
    const form = await dialog('Edit event');
    fireEvent.click(form.getByRole('button', { name: 'All events' }));
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(requests('PATCH', 'calendar.event')).toHaveLength(1));
    const sent = requests('PATCH', 'calendar.event')[0]?.body as { start: string };
    expect(weekday(new Date(sent.start))).toBe(weekday(new Date(start)));
  });

  it('says when saving moves the event to another source', async () => {
    const google = calendar({ name: 'Work' }, { providerId: 'google' });
    const dentist = event({ start, end: at(0, 11) }, { in: family });
    renderCalendarApp({
      calendars: [family, google],
      events: [dentist],
      providers: [provider('calendar', 'Calendar'), provider('google', 'Google')],
      path: `/week?event=${encodeURIComponent(formatEventAddress(dentist))}`,
    });
    fireEvent.click((await dialog('Dentist')).getByRole('button', { name: 'Edit' }));
    const form = await dialog('Edit event');
    fireEvent.click(form.getByRole('button', { name: 'Work' }));
    expect(await form.findByText(/Google/, { selector: 'p, div' })).toBeTruthy();
  });
});
