import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatEventAddress } from '../../src/app.paths';
import { calendar, event, renderCalendarApp } from '../support/calendar-app';

const family = calendar();
const mail = {
  handlers: [
    {
      appId: 'mail',
      appName: 'Mail',
      action: 'send',
      kind: 'request',
      iconUrl: 'http://mail.test/icon.svg',
      url: 'http://mail.test/handle',
    },
  ],
};
const handled = ({ path }: { path: string }) =>
  path.endsWith('calendar.invitation/handlers') ? Response.json(mail) : undefined;

const dialog = async (name: string | RegExp) => within(await screen.findByRole('dialog', { name }));

const opened = (entity: { providerId: string; ownerId: string; id: string }) =>
  `/week?event=${encodeURIComponent(formatEventAddress(entity))}`;

const sam = { name: 'Sam', address: 'sam@example.com', answer: 'accepted' as const };
const kim = { name: 'Kim', address: 'kim@example.com', answer: 'needs-action' as const };

describe('guests of one’s own event', () => {
  it('shows their answers and tells them what they missed', async () => {
    const dinner = event({ title: 'Dinner', guests: [sam, kim], untold: true }, { in: family });
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [dinner],
      path: opened(dinner),
      intercept: handled,
    });
    const detail = await dialog('Dinner');
    expect(detail.getByText('1 accepted, 1 waiting')).toBeTruthy();
    fireEvent.click(await detail.findByRole('button', { name: 'Send' }));
    await waitFor(() => expect(requests('POST', '/notify')).toHaveLength(1));
    expect(await screen.findByText('Invitations sent')).toBeTruthy();
  });

  it('asks before deleting, and tells them when asked to', async () => {
    const dinner = event({ title: 'Dinner', guests: [sam] }, { in: family });
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [dinner],
      path: opened(dinner),
      intercept: handled,
    });
    const detail = await dialog('Dinner');
    await waitFor(() => expect(requests('GET', 'calendar.invitation/handlers')).toHaveLength(1));
    fireEvent.click(detail.getByRole('button', { name: 'Delete' }));
    const question = await dialog('Delete this event?');
    fireEvent.click(question.getByRole('button', { name: 'Delete and tell guests' }));
    await waitFor(() => expect(requests('POST', '/notify')).toHaveLength(1));
    expect(requests('POST', '/trash')).toHaveLength(1);
  });
});

describe('an invitation received', () => {
  const invited = () =>
    event(
      {
        title: 'Review',
        organizer: { name: 'Lee', address: 'lee@example.com' },
        answer: 'needs-action',
      },
      { in: family },
    );

  it('answers, and can’t be edited', async () => {
    const review = invited();
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [review],
      path: opened(review),
    });
    const detail = await dialog('Review');
    expect(detail.getByText('Invited by Lee')).toBeTruthy();
    expect(detail.getByText('Only the organizer can change this event.')).toBeTruthy();
    expect(detail.queryByRole('button', { name: 'Edit' })).toBeNull();
    fireEvent.click(detail.getByRole('button', { name: 'Maybe' }));
    await waitFor(() => expect(requests('POST', '/respond')).toHaveLength(1));
    expect(requests('POST', '/respond')[0]?.body).toEqual({ answer: 'tentative' });
  });

  it('asks before dropping one unanswered', async () => {
    const review = invited();
    const { requests } = renderCalendarApp({
      calendars: [family],
      events: [review],
      path: opened(review),
    });
    fireEvent.click((await dialog('Review')).getByRole('button', { name: 'Delete' }));
    const question = await dialog('Tell Lee you won’t come?');
    fireEvent.click(question.getByRole('button', { name: 'Decline and delete' }));
    await waitFor(() => expect(requests('POST', '/trash')).toHaveLength(1));
    expect(requests('POST', '/respond')[0]?.body).toEqual({ answer: 'declined' });
  });
});

describe('import', () => {
  it('says what came in, and takes it back', async () => {
    const { requests } = renderCalendarApp({
      calendars: [family],
      path: '/calendars',
      intercept: ({ path }) =>
        path.endsWith('/operations/import')
          ? Response.json({ batch: 'b1', added: 12, updated: 0, skipped: 1, simplified: 2 })
          : undefined,
    });
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Actions for Family' }), {
      key: 'Enter',
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import' }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['BEGIN:VCALENDAR'], 'a.ics', { type: 'text/calendar' })] },
    });
    expect(
      await screen.findByText('12 events added, 1 skipped. 2 repeating events kept as one date'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(requests('POST', 'undo-import')).toHaveLength(1));
    expect(requests('POST', 'undo-import')[0]?.body).toEqual({ batch: 'b1' });
  });
});
