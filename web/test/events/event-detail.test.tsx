import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatEventAddress } from '../../src/app.paths';
import { at, CAMILLE, calendar, event, provider, renderCalendarApp } from '../support/calendar-app';

const family = calendar();

const opened = (entity: { providerId: string; ownerId: string; id: string }, start?: string) =>
  `/week?event=${encodeURIComponent(formatEventAddress(entity))}${start ? `&start=${start}` : ''}`;

const dialog = async (name: string | RegExp) => within(await screen.findByRole('dialog', { name }));

const names = (scope: ReturnType<typeof within>) =>
  scope.getAllByRole('button').map((button: HTMLElement) => button.textContent || button.ariaLabel);

describe('an event’s detail', () => {
  it('says what it is and offers what an editor may do', async () => {
    const dentist = event(
      {
        location: '12 Main Street',
        guests: [{ name: 'Sam', address: 'sam@example.com', answer: null }],
      },
      { in: family },
    );
    renderCalendarApp({ calendars: [family], events: [dentist], path: opened(dentist) });
    const detail = await dialog('Dentist');
    expect(detail.getByText('12 Main Street')).toBeTruthy();
    expect(detail.getByText('Sam')).toBeTruthy();
    expect(detail.getByText('Family')).toBeTruthy();
    await waitFor(() => expect(detail.getByRole('button', { name: 'Send an email' })).toBeTruthy());
    expect(detail.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(detail.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('deletes at once, with Undo, and leaves the address', async () => {
    const dentist = event({}, { in: family });
    const { state, router } = renderCalendarApp({
      calendars: [family],
      events: [dentist],
      path: opened(dentist),
    });
    fireEvent.click((await dialog('Dentist')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(state.events).toHaveLength(0));
    expect(router.state.location.search).toBe('');
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(state.events).toHaveLength(1));
  });

  it('asks which days of a series to delete', async () => {
    const start = at(0, 10);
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
      path: opened(series, start),
    });
    const detail = await dialog('Dentist');
    expect(detail.getByText('Every week')).toBeTruthy();
    fireEvent.click(detail.getByRole('button', { name: 'Delete' }));
    const question = await dialog('Delete “Dentist”?');
    expect(question.getByText('This event repeats every week.')).toBeTruthy();
    fireEvent.click(question.getByRole('button', { name: 'Delete this event' }));
    await waitFor(() => expect(requests('POST', 'delete-occurrence')).toHaveLength(1));
    expect(requests('POST', 'delete-occurrence')[0]?.body).toEqual({ start });
  });

  it('lets a viewer read only', async () => {
    const theirs = calendar({ name: 'Work' }, { ownerId: CAMILLE, permissions: ['read'] });
    const meeting = event({ title: 'Meeting' }, { in: theirs, permissions: ['read'] });
    renderCalendarApp({ calendars: [theirs], events: [meeting], path: opened(meeting) });
    const detail = await dialog('Meeting');
    expect(detail.getByText('You can view this calendar but not change it.')).toBeTruthy();
    await waitFor(() => expect(detail.getByText('Work, shared by Camille')).toBeTruthy());
    expect(names(detail)).not.toContain('Edit');
    expect(names(detail)).not.toContain('Delete');
  });

  it('removes an event shared alone', async () => {
    const theirs = calendar({ name: 'Work' }, { ownerId: CAMILLE });
    const meeting = event(
      { title: 'Meeting' },
      {
        ownerId: CAMILLE,
        permissions: ['read'],
        via: { type: 'calendar.event', id: crypto.randomUUID() },
      },
    );
    renderCalendarApp({ calendars: [theirs], events: [meeting], path: opened(meeting) });
    const detail = await dialog('Meeting');
    await waitFor(() =>
      expect(detail.getByText('You can’t see the rest of Camille’s calendar.')).toBeTruthy(),
    );
    expect(detail.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('sends the person to grant more when the source is read only', async () => {
    const google = provider('google', 'Google', { writable: false });
    const theirs = calendar({ name: 'Work' }, { providerId: 'google' });
    const meeting = event({ title: 'Meeting' }, { in: theirs, url: 'http://google.test/e' });
    renderCalendarApp({
      calendars: [theirs],
      events: [meeting],
      providers: [provider('calendar', 'Calendar'), google],
      path: opened(meeting),
    });
    const detail = await dialog('Meeting');
    expect(detail.getByRole('button', { name: 'Open in Google' })).toBeTruthy();
    expect(names(detail)).not.toContain('Edit');
  });

  it('says when the event is gone', async () => {
    renderCalendarApp({
      path: opened({ providerId: 'calendar', ownerId: CAMILLE, id: 'nothing' }),
    });
    const detail = await dialog('This event no longer exists');
    expect(detail.getByText('It was deleted, or isn’t shared with you any more.')).toBeTruthy();
  });
});
