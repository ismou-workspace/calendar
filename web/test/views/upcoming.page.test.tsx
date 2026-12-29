import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { at, calendar, event, renderCalendarApp } from '../support/calendar-app';

describe('upcoming', () => {
  const family = calendar();

  it('groups by day, with the count, then shows more', async () => {
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [
        event({ title: 'Vet', start: at(1, 9), end: at(1, 10) }, { in: family }),
        event(
          { title: 'Lunch', start: at(1, 12), end: at(1, 13), location: 'Harbour' },
          { in: family },
        ),
      ],
      path: '/upcoming',
    });
    expect(await screen.findByText('Tomorrow')).toBeTruthy();
    expect(screen.getByText('2 events')).toBeTruthy();
    expect(screen.getByText('12:00–13:00, Harbour')).toBeTruthy();
    const asked = requests('GET', 'calendar.event').length;
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(requests('GET', 'calendar.event').length).toBeGreaterThan(asked));
  });

  it('says nothing is planned', async () => {
    renderCalendarApp({ calendars: [family], path: '/upcoming' });
    expect(await screen.findByText('Nothing planned')).toBeTruthy();
  });

  it('lists what is to come before what passed', async () => {
    renderCalendarApp({
      calendars: [family],
      events: [
        event({ title: 'Old checkup', start: at(-10), end: at(-10, 11) }, { in: family }),
        event({ title: 'Next checkup', start: at(10), end: at(10, 11) }, { in: family }),
      ],
      path: '/upcoming?q=checkup',
    });
    await screen.findByText('Next checkup');
    const titles = [...document.querySelectorAll('li b')].map((one) => one.textContent);
    expect(titles).toEqual(['Next checkup', 'Old checkup']);
    expect(screen.getByRole('heading', { name: 'Past' })).toBeTruthy();
  });

  it('groups what a search finds by day, under its title and with its count', async () => {
    renderCalendarApp({
      calendars: [family],
      events: [
        event({ title: 'Checkup A', start: at(1, 9), end: at(1, 10) }, { in: family }),
        event({ title: 'Checkup B', start: at(1, 12), end: at(1, 13) }, { in: family }),
      ],
      path: '/upcoming?q=checkup',
    });
    expect(await screen.findByRole('heading', { name: 'Upcoming' })).toBeTruthy();
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(screen.getByText('2 events')).toBeTruthy();
    expect(screen.getByText('“checkup”')).toBeTruthy();
  });

  it('clears a search that found nothing', async () => {
    const { router } = renderCalendarApp({ path: '/upcoming?q=dromedary' });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear search' }));
    expect(router.state.location.search).toBe('');
  });
});
