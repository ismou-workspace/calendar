import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { at, CAMILLE, calendar, event, provider, renderCalendarApp } from '../support/calendar-app';

const family = calendar();
const work = calendar({ name: 'Work', color: 'mint' });

const menu = async (name: string) =>
  fireEvent.keyDown(await screen.findByRole('button', { name }), {
    key: 'Enter',
  });
const items = () => screen.getAllByRole('menuitem').map((item) => item.textContent);

describe('the calendars page', () => {
  it('lists own and received calendars with their menus', async () => {
    const theirs = calendar({ name: 'Trips' }, { ownerId: CAMILLE, permissions: ['read'] });
    renderCalendarApp({
      calendars: [family, theirs],
      events: [event({ start: at(2, 10), end: at(2, 11) }, { in: family })],
      path: '/calendars',
    });
    expect(await screen.findByText('1 event')).toBeTruthy();
    expect(screen.getByText('Your calendars')).toBeTruthy();
    expect(await screen.findByText('Shared by Camille, view only')).toBeTruthy();
    await menu('Family');
    expect(items()).toEqual([
      'Show only this calendar',
      'Edit calendar',
      'Share',
      'Import',
      'Export',
      'Delete',
    ]);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    await menu('Trips');
    expect(items()).toEqual([
      'Show only this calendar',
      'Colour',
      'Export',
      'Who has access',
      'Remove from my calendars',
    ]);
  });

  it('marks each calendar with its colour dot, not an icon', async () => {
    renderCalendarApp({ calendars: [family, work], path: '/calendars' });
    await screen.findByRole('button', { name: 'Work' });
    const row = screen.getByRole('button', { name: 'Work' }).closest('li') as HTMLElement;
    expect(row.querySelector('[data-tint="mint"]')).toBeTruthy();
    expect(row.querySelector('svg')).toBeNull();
  });

  it('makes a calendar from the button under the list', async () => {
    renderCalendarApp({ calendars: [family], path: '/calendars' });
    fireEvent.click(await screen.findByRole('button', { name: 'New calendar' }));
    expect(await screen.findByRole('heading', { name: 'New calendar' })).toBeTruthy();
  });

  it('shows the Display button, with the calendars it can hide', async () => {
    renderCalendarApp({ calendars: [family, work], path: '/calendars' });
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Display' }), { key: 'Enter' });
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Work' })).toBeTruthy();
  });

  it('names a calendar by its name, and gives its events in the count', async () => {
    renderCalendarApp({
      calendars: [family],
      events: [event({ start: at(2, 10), end: at(2, 11) }, { in: family })],
      path: '/calendars',
    });
    expect(await screen.findByRole('button', { name: 'Family' })).toBeTruthy();
    expect(screen.getByText('1 event')).toBeTruthy();
  });

  it('exports the whole calendar in one request, named as its file', async () => {
    const saved: Blob[] = [];
    const names: string[] = [];
    Object.assign(URL, {
      createObjectURL: vi.fn((blob: Blob) => {
        saved.push(blob);
        return 'blob:calendar';
      }),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const { requests } = renderCalendarApp({ calendars: [family, work], path: '/calendars' });
    await menu('Family');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(names).toEqual(['Family.ics']);
    expect(await saved[0]?.text()).toContain('BEGIN:VCALENDAR');
    const [request] = requests('GET', `/${family.id}/operations/export`);
    expect(request?.search.toString()).toBe('');
    vi.restoreAllMocks();
  });

  it('shows one calendar only, and takes it back', async () => {
    const { state, router } = renderCalendarApp({
      calendars: [family, work],
      path: '/calendars',
    });
    await menu('Family');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show only this calendar' }));
    expect(await screen.findByText('Showing only “Family”')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/week');
    await waitFor(() => expect(state.preferences.hidden.map((one) => one.id)).toEqual([work.id]));
    expect(state.preferences.birthdays).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(state.preferences.hidden).toEqual([]));
    expect(state.preferences.birthdays).toBe(true);
  });

  it('deletes to the trash, with Undo', async () => {
    const { state } = renderCalendarApp({ calendars: [family, work], path: '/calendars' });
    await menu('Work');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(state.calendars).toHaveLength(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(state.calendars).toHaveLength(2));
  });

  it('asks before what a source can’t take back', async () => {
    const google = provider('google', 'Google');
    google.operations = google.operations.filter((one) => one !== 'trash');
    const theirs = calendar({ name: 'Errands' }, { providerId: 'google' });
    const { state } = renderCalendarApp({
      calendars: [family, theirs],
      providers: [provider('calendar', 'Calendar'), google],
      path: '/calendars',
    });
    await menu('Errands');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const question = within(await screen.findByRole('dialog', { name: 'Delete “Errands”?' }));
    fireEvent.click(question.getByRole('button', { name: 'Keep' }));
    expect(state.calendars).toHaveLength(2);
  });

  it('creates a calendar, lilac by default, and checks its name', async () => {
    const { state, requests } = renderCalendarApp({ calendars: [], path: '/calendars' });
    fireEvent.click(await screen.findByRole('button', { name: 'Create a calendar' }));
    const form = within(await screen.findByRole('dialog', { name: 'New calendar' }));
    fireEvent.click(form.getByRole('button', { name: 'Create' }));
    expect(await form.findByText('Enter a name.')).toBeTruthy();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Garden' } });
    fireEvent.click(form.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(state.calendars).toHaveLength(1));
    expect(requests('POST', 'calendar.calendar')[0]?.body).toEqual({
      name: 'Garden',
      color: 'lilac',
    });
  });

  it('shares busy times as their own level', async () => {
    const sharing = (permissions: string[], shares: unknown[] = []) =>
      Response.json({ owner: null, shares, inherited: [], permissions });
    const camille = {
      id: CAMILLE,
      email: 'camille@example.com',
      name: 'Camille',
      avatar: { kind: 'generated', seed: CAMILLE },
    };
    renderCalendarApp({
      calendars: [family],
      intercept: ({ method, path }) => {
        if (method !== 'GET') return undefined;
        if (path.endsWith('calendar.availability')) {
          return Response.json({ providers: [provider('calendar', 'Calendar')], entities: [] });
        }
        if (path.endsWith('/shares')) {
          return path.includes('calendar.availability')
            ? sharing(
                ['read', 'share'],
                [
                  {
                    account: camille,
                    permissions: ['read'],
                    grantedBy: null,
                    grantedAt: '2026-01-01T10:00:00.000Z',
                  },
                ],
              )
            : sharing(['read', 'write', 'share']);
        }
        return undefined;
      },
      path: '/calendars',
    });
    await menu('Family');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }));
    const share = within(await screen.findByRole('dialog', { name: 'Share “Family”' }));
    expect(
      share.getByText(
        'People you add will see every event in this calendar. Editors can also add events.',
      ),
    ).toBeTruthy();
    expect(await share.findByText('Busy times only')).toBeTruthy();
  });
});
