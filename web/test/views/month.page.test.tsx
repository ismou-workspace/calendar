import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { at, calendar, event, renderCalendarApp } from '../support/calendar-app';

describe('the month', () => {
  const family = calendar();

  it('shows two events of a day and counts the others', async () => {
    renderCalendarApp({
      calendars: [family],
      events: [9, 11, 14].map((hour) =>
        event({ title: `At ${hour}`, start: at(0, hour), end: at(0, hour + 1) }, { in: family }),
      ),
      path: '/month',
    });
    expect(await screen.findByText('At 9')).toBeTruthy();
    expect(screen.getByText('At 11')).toBeTruthy();
    expect(screen.queryByText('At 14')).toBeNull();
    expect(screen.getByText('1 more')).toBeTruthy();
  });

  it('opens a day in its week, and the count alone', async () => {
    const { router } = renderCalendarApp({
      calendars: [family],
      events: [event({}, { in: family })],
      path: '/month?date=2026-08-12',
    });
    // English reads day first: "20 August", as the other dates do.
    fireEvent.click(await screen.findByRole('button', { name: /20 August$/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
    expect(router.state.location.search).toBe('?date=2026-08-20');
    await router.navigate('/month');
    fireEvent.click(await screen.findByText('Dentist'));
    await waitFor(() => expect(router.state.location.search).toContain('days=1'));
  });
});
