import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { calendar, event, provider, renderCalendarApp } from '../support/calendar-app';

const failed = () => Response.json({ error: { message: 'Down.' } }, { status: 500 });

describe('the states of the pages', () => {
  it('says nothing could be loaded', async () => {
    renderCalendarApp({
      intercept: ({ path }) => (path.includes('calendar.event') ? failed() : undefined),
    });
    expect(
      await screen.findByText('Your events couldn’t be loaded', {}, { timeout: 10_000 }),
    ).toBeTruthy();
  });

  it('names a source that did not answer and keeps the rest', async () => {
    renderCalendarApp({
      providers: [
        provider('calendar', 'Calendar'),
        provider('google', 'Google', { available: false }),
      ],
      events: [event({}, { in: calendar() })],
    });
    expect(
      await screen.findByText('Google isn’t responding, so its calendars are missing'),
    ).toBeTruthy();
  });

  it('offers a calendar when there is none', async () => {
    renderCalendarApp({ calendars: [] });
    expect(await screen.findByRole('button', { name: 'Create a calendar' })).toBeTruthy();
  });

  it('knows no such page, and / is the week', async () => {
    renderCalendarApp({ path: '/nowhere' });
    expect(await screen.findByText('This page doesn’t exist')).toBeTruthy();
  });

  it('opens each place', async () => {
    const { router } = renderCalendarApp({ path: '/' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
    for (const path of ['/month', '/upcoming', '/calendars', '/new']) {
      await router.navigate(path);
      expect(router.state.location.pathname).toBe(path);
      expect(await screen.findByRole('navigation')).toBeTruthy();
    }
  });
});
