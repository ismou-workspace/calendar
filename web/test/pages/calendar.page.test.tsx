import {
  type AssistantRegistry,
  entityQueryKeys,
  PlatformProvider,
  relayed,
  useAssistantRegistry,
} from '@ismou-workspace/app-react';
import {
  CALENDAR_TYPE_ID,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
  type Recurrence,
} from '@ismou-workspace/calendar-contracts';
import { CONTACT_TYPE_ID } from '@ismou-workspace/contacts-contracts';
import {
  APP_PROTOCOL_PATHS,
  type AppSessionState,
  CORE_API_PATHS,
  type DelegablePermission,
  type Entity,
  type EntityList,
  fillPath,
  type ProviderSummary,
} from '@ismou-workspace/contracts';
import { createQueryClient } from '@ismou-workspace/web-kit';
import { stubFetch } from '@ismou-workspace/web-kit/testing';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appRoutes } from '../../src/app.router';
import {
  ADA,
  CALENDAR_APP,
  CALENDAR_APP_EVENTS,
  calendar,
  contact,
  event,
  GOOGLE,
  GRACE,
  provider,
} from '../support/calendar-fixtures';

const EVERYTHING: DelegablePermission[] = [
  'account:read',
  'directory:read',
  'calendar.calendar:read',
  'calendar.calendar:write',
  'calendar.calendar:share',
  'calendar.event:read',
  'calendar.event:write',
  'calendar.event:share',
  'contacts.contact:read',
];

const work = calendar('work', 'Work');
const team = calendar('team', 'Team', { ownerId: GRACE.id, permissions: ['read'] }, 'green');
const holidays = calendar('holidays', 'Holidays', { providerId: 'google' }, 'red');
/** A provider of calendars that never stored the account's own. */
const NOTES = provider('notes', 'Notes', { consented: false });

const weekly: Recurrence = {
  frequency: 'weekly',
  interval: 1,
  weekdays: [],
  end: { kind: 'never' },
};
const standup = event('standup', work, { title: 'Standup', recurrence: weekly });
const offsite = event('offsite', holidays, { title: 'Offsite', recurrence: weekly });

/** What a search finds, far from today whenever the tests run: to come, and past. */
const budgetSync = event('budget-sync', work, {
  title: 'Budget sync',
  start: '2099-01-05T08:00:00.000Z',
  end: '2099-01-05T09:00:00.000Z',
  recurrence: weekly,
});
const lunch = event('lunch', holidays, {
  title: 'Lunch',
  location: 'Budget café',
  start: '2099-02-02T11:00:00.000Z',
  end: '2099-02-02T12:00:00.000Z',
});
const budgetReview = event('budget-review', work, {
  title: 'Budget review',
  start: '2001-03-05T09:00:00.000Z',
  end: '2001-03-05T10:00:00.000Z',
});

function session(permissions: DelegablePermission[]): AppSessionState {
  return {
    status: 'authenticated',
    appId: 'calendar',
    account: ADA,
    permissions,
    preferences: { locale: 'en' },
    administrator: false,
    coreUrl: 'http://core.test/',
  };
}

const list = (providers: ProviderSummary[], entities: Entity[]): EntityList => ({
  providers,
  entities,
});
const entitiesPath = (type: string) => relayed(fillPath(CORE_API_PATHS.entities, { type }));
const providerEntitiesPath = (type: string, providerId: string) =>
  relayed(fillPath(CORE_API_PATHS.providerEntities, { type, providerId }));
const operationPath = (entity: Entity, operation: string) =>
  relayed(
    fillPath(CORE_API_PATHS.entityOperation, {
      type: entity.type,
      providerId: entity.providerId,
      ownerId: entity.ownerId,
      entityId: entity.id,
      operation,
    }),
  );

/** jsdom measures nothing: the design system's observers watch in vain. */
class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** Keeps the page's assistant registry for the test to read. */
function AssistantProbe({ holder }: { holder: { registry: AssistantRegistry | null } }) {
  holder.registry = useAssistantRegistry();
  return null;
}

interface RenderOptions {
  /** The calendars the account reaches. */
  calendars?: Entity[];
  /** Where the app opens. */
  at?: string;
  /** Whether the Google bridge offers the account calendars now (not turned off, linked). */
  googleActive?: boolean;
}

function renderApp(
  permissions = EVERYTHING,
  {
    calendars = [work, team, holidays],
    at = '/?date=2026-06-17',
    googleActive = true,
  }: RenderOptions = {},
) {
  vi.stubGlobal('ResizeObserver', NoResizeObserver);
  let listed = calendars;
  // What the providers answer now: another device may change it.
  let events = [standup, offsite];
  let contacts = [contact('linus', 'Linus', '1969-06-28')];
  const fetchMock = stubFetch({
    [`GET ${APP_PROTOCOL_PATHS.session}`]: () => Response.json(session(permissions)),
    [`GET ${relayed(CORE_API_PATHS.launcher)}`]: () => Response.json({ entries: [] }),
    [`GET ${relayed(CORE_API_PATHS.directory)}`]: () => Response.json({ accounts: [GRACE] }),
    [`GET ${entitiesPath(CALENDAR_TYPE_ID)}`]: () =>
      Response.json(
        list(
          [
            CALENDAR_APP,
            provider('google', 'Google', {
              operations: ['list', 'read', 'create', 'update'],
              active: googleActive,
            }),
            NOTES,
          ],
          listed,
        ),
      ),
    // A search finds its events at any date; a range, the views' events.
    [`GET ${entitiesPath(EVENT_TYPE_ID)}`]: ({ url }) =>
      Response.json(
        list(
          [CALENDAR_APP_EVENTS, GOOGLE],
          url.searchParams.has('search')
            ? [budgetReview, budgetSync, lunch].filter((found) =>
                `${found.data.title} ${found.data.location}`
                  .toLowerCase()
                  .includes(url.searchParams.get('search') ?? ''),
              )
            : events,
        ),
      ),
    [`GET ${entitiesPath(CONTACT_TYPE_ID)}`]: () =>
      Response.json(list([provider('contacts', 'Contacts')], contacts)),
    [`POST ${providerEntitiesPath(CALENDAR_TYPE_ID, 'google')}`]: ({ init }) =>
      Response.json(
        {
          provider: GOOGLE,
          entity: {
            ...calendar('new', 'Trips', { providerId: 'google' }),
            data: JSON.parse(String(init?.body)),
          },
        },
        { status: 201 },
      ),
    [`POST ${providerEntitiesPath(CALENDAR_TYPE_ID, 'calendar')}`]: ({ init }) => {
      const created = {
        ...calendar('created', 'Trips'),
        data: JSON.parse(String(init?.body)),
      };
      listed = [...listed, created];
      return Response.json({ provider: CALENDAR_APP, entity: created }, { status: 201 });
    },
    [`POST ${operationPath(standup, EVENT_OPERATIONS.deleteOccurrence)}`]: () =>
      new Response(null, { status: 204 }),
  });
  const router = createMemoryRouter(appRoutes, { initialEntries: [at] });
  const holder: { registry: AssistantRegistry | null } = { registry: null };
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <PlatformProvider>
        <AssistantProbe holder={holder} />
        <RouterProvider router={router} />
      </PlatformProvider>
    </QueryClientProvider>,
  );
  /** What the page tells the platform's assistant, and runs when it asks. */
  const assistant = () => {
    if (!holder.registry) throw new Error('No assistant registry.');
    return holder.registry;
  };
  /** Changes what the providers answer, as another device would. */
  const elsewhere = {
    events: (changed: Entity[]) => {
      events = changed as typeof events;
    },
    contacts: (changed: Entity[]) => {
      contacts = changed as typeof contacts;
    },
  };
  return { fetchMock, router, assistant, queryClient, elsewhere };
}

function requestsTo(fetchMock: ReturnType<typeof stubFetch>, method: string, path: string) {
  return fetchMock.mock.calls.filter(
    ([input, init]) => (init?.method ?? 'GET') === method && String(input).startsWith(path),
  );
}

async function menuOf(name: string) {
  fireEvent.contextMenu(await screen.findByRole('button', { name }));
  const menu = await screen.findByRole('menu', { name: `Actions for ${name}` });
  return within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('CalendarPage', () => {
  it('groups the calendars of every provider, the shared ones marked', async () => {
    renderApp();

    expect(await screen.findByRole('button', { name: 'Work' })).toBeDefined();
    expect(
      await screen.findByRole('button', { name: 'Team', description: 'Shared by Grace' }),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Holidays' })).toBeDefined();
    expect(screen.getByText('Google')).toBeDefined();
    // A provider holding none of the account's calendars, and none shared, stays out.
    expect(screen.queryByText('Notes')).toBeNull();
  });

  it('heads a single group of the account’s calendars "My calendars", the provider unsaid', async () => {
    renderApp(EVERYTHING, { calendars: [work, team], googleActive: false });

    expect(await screen.findByRole('button', { name: 'Work' })).toBeDefined();
    const sidebar = screen.getByRole('navigation', { name: 'Calendars' });
    expect(within(sidebar).getByText('My calendars')).toBeDefined();
    expect(within(sidebar).queryByText('Calendar')).toBeNull();
    // A bridge turned off, or not linked, holds none of the account's calendars.
    expect(within(sidebar).queryByText('Google')).toBeNull();
    expect(screen.getByRole('button', { name: 'New calendar' })).toBeDefined();
  });

  it('offers on each calendar only what its provider and the account’s access allow', async () => {
    renderApp();

    expect(await menuOf('Work')).toEqual(['Edit', 'Share', 'Delete']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    // Google does not delete calendars; Team is only readable.
    expect(await menuOf('Holidays')).toEqual(['Edit', 'Share']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(await menuOf('Team')).toEqual(['Who has access']);
  });

  it('creates a calendar at the provider chosen', async () => {
    const { fetchMock } = renderApp();

    fireEvent.click(await screen.findByRole('button', { name: 'New calendar in Calendar' }));
    const dialog = await screen.findByRole('dialog');
    const keptIn = within(dialog).getByRole('button', { name: 'Kept in' });
    expect(keptIn.textContent).toBe('Calendar');
    fireEvent.keyDown(keptIn, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Google' }));
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Trips' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create calendar' }));

    await waitFor(() =>
      expect(
        requestsTo(fetchMock, 'POST', providerEntitiesPath(CALENDAR_TYPE_ID, 'google')),
      ).toHaveLength(1),
    );
    const [[, init] = []] = requestsTo(
      fetchMock,
      'POST',
      providerEntitiesPath(CALENDAR_TYPE_ID, 'google'),
    );
    expect(JSON.parse(String(init?.body))).toEqual({ name: 'Trips', color: 'cyan' });
  });

  it('deletes one occurrence only where the provider implements it', async () => {
    const { fetchMock } = renderApp();

    fireEvent.click((await screen.findAllByRole('button', { name: /Offsite/ }))[0] as HTMLElement);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Delete this one' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Delete all' })).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click((await screen.findAllByRole('button', { name: /Standup/ }))[0] as HTMLElement);
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete this one' }));

    await waitFor(() =>
      expect(
        requestsTo(fetchMock, 'POST', operationPath(standup, EVENT_OPERATIONS.deleteOccurrence)),
      ).toHaveLength(1),
    );
  });

  it('shows the contacts’ birthdays, and no birthday calendar without contacts to read', async () => {
    renderApp();
    expect(await screen.findByRole('button', { name: /Linus’s birthday/ })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Birthdays' })).toBeDefined();
    cleanup();
    vi.unstubAllGlobals();

    renderApp(EVERYTHING.filter((permission) => permission !== 'contacts.contact:read'));
    expect((await screen.findAllByRole('button', { name: /Standup/ })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Birthdays' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Linus’s birthday/ })).toBeNull();
  });

  it('creates a calendar first when no calendar takes the new event, then the event in it', async () => {
    const { fetchMock } = renderApp(EVERYTHING, {
      calendars: [team],
      at: '/?view=agenda&date=2026-06-17',
    });

    // Once the calendars are known: Grace's, which Ada may only read.
    await screen.findByRole('button', { name: 'Team', description: 'Shared by Grace' });
    fireEvent.click(screen.getByRole('button', { name: 'New event' }));
    let dialog = await screen.findByRole('dialog', { name: 'New calendar' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Trips' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create calendar' }));

    dialog = await screen.findByRole('dialog', { name: 'New event' });
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Calendar' }).textContent).toBe('Trips'),
    );
    expect(
      requestsTo(fetchMock, 'POST', providerEntitiesPath(CALENDAR_TYPE_ID, 'calendar')),
    ).toHaveLength(1);
  });

  it('closes the calendar creation a new event opened, when it is cancelled', async () => {
    renderApp(EVERYTHING, { calendars: [team], at: '/?view=agenda&date=2026-06-17' });

    // Once the calendars are known: Grace's, which Ada may only read.
    await screen.findByRole('button', { name: 'Team', description: 'Shared by Grace' });
    fireEvent.click(screen.getByRole('button', { name: 'New event' }));
    const dialog = await screen.findByRole('dialog', { name: 'New calendar' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('live updates', () => {
  it('keeps every entity query under its type', async () => {
    const { queryClient } = renderApp();
    await screen.findByRole('button', { name: /Linus’s birthday/ });

    const entityTypes = queryClient
      .getQueryCache()
      .getAll()
      .filter(({ queryKey }) => queryKey[0] === 'entities')
      .map(({ queryKey }) => queryKey[1]);
    expect(new Set(entityTypes)).toEqual(
      new Set([CALENDAR_TYPE_ID, EVENT_TYPE_ID, CONTACT_TYPE_ID]),
    );
  });

  it('shows the events changed elsewhere once their type’s lists refetch', async () => {
    const { queryClient, elsewhere } = renderApp();
    await screen.findAllByRole('button', { name: /Standup/ });

    elsewhere.events([{ ...standup, data: { ...standup.data, title: 'Daily' } }, offsite]);
    // What a notice of `calendar.event` refetches.
    await queryClient.invalidateQueries({ queryKey: entityQueryKeys.lists(EVENT_TYPE_ID) });

    expect((await screen.findAllByRole('button', { name: /Daily/ })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Standup/ })).toBeNull();
  });

  it('follows the contacts: a birthday changed in Contacts shows once their lists refetch', async () => {
    const { queryClient, elsewhere } = renderApp();
    await screen.findByRole('button', { name: /Linus’s birthday/ });

    elsewhere.contacts([
      contact('linus', 'Linus', '1969-06-28'),
      contact('ada', 'Margaret', '1936-06-20'),
    ]);
    // What a notice of `contacts.contact` refetches.
    await queryClient.invalidateQueries({ queryKey: entityQueryKeys.lists(CONTACT_TYPE_ID) });

    expect(await screen.findByRole('button', { name: /Margaret’s birthday/ })).toBeDefined();
  });
});

describe('the search', () => {
  async function search(words: string) {
    fireEvent.click(await screen.findByRole('button', { name: 'Search in Calendar' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Search in Calendar' }), {
      target: { value: words },
    });
  }
  const optionsOf = async (group: string) =>
    within(await screen.findByRole('group', { name: group }))
      .getAllByRole('option')
      .map((option) => option.textContent);

  it('finds the events at any date, to come and past, by their title first', async () => {
    const { fetchMock } = renderApp();
    await search('budget');

    expect(await optionsOf('Upcoming')).toEqual([
      expect.stringMatching(/^Budget sync.*Work$/),
      expect.stringMatching(/^Lunch.*Holidays · Budget café$/),
    ]);
    expect(await optionsOf('Past')).toEqual([expect.stringMatching(/^Budget review.*2001.*Work$/)]);
    expect(screen.queryByRole('group', { name: 'Calendars' })).toBeNull();
    const searches = requestsTo(fetchMock, 'GET', entitiesPath(EVENT_TYPE_ID)).filter(([input]) =>
      String(input).includes('search='),
    );
    expect(searches).toHaveLength(1);
  });

  it('finds the calendars by name, and shows a hidden one', async () => {
    renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Work' }));
    expect(screen.getByRole('button', { name: 'Work' }).getAttribute('aria-pressed')).toBe('false');
    await search('wor');

    fireEvent.click((await screen.findAllByRole('option', { name: /^Work/ }))[0] as HTMLElement);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Work' }).getAttribute('aria-pressed')).toBe(
        'true',
      ),
    );
  });

  it('opens an event on the day of its next occurrence, its detail open', async () => {
    const { router } = renderApp();
    await search('budget');

    fireEvent.click(await screen.findByRole('option', { name: /^Budget sync/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Edit event' });
    expect((within(dialog).getByLabelText('Title') as HTMLInputElement).value).toBe('Budget sync');
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get('view')).toBe('day');
    expect(params.get('date')).toBe('2099-01-05');
  });

  it('lists every result in the agenda, until the search is cleared', async () => {
    const { router } = renderApp();
    await search('budget');

    fireEvent.click(await screen.findByRole('option', { name: 'See all results for “budget”' }));

    expect(await screen.findByText('Every event matching “budget”, at any date.')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Agenda' })).toBeDefined();
    expect(await screen.findByRole('button', { name: /Budget review/ })).toBeDefined();
    expect(screen.getByRole('button', { name: /Budget sync/ })).toBeDefined();
    expect(screen.getByRole('button', { name: /Lunch/ })).toBeDefined();
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('budget');

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).get('q')).toBeNull(),
    );
    expect((await screen.findAllByRole('button', { name: /Standup/ })).length).toBeGreaterThan(0);
    expect(screen.queryByText('Every event matching “budget”, at any date.')).toBeNull();
  });
});

describe('what the calendar tells the assistant', () => {
  const refOf = ({ providerId, ownerId, id }: Entity) => ({ providerId, ownerId, id });

  async function renderShown(at?: string) {
    const app = renderApp(EVERYTHING, at ? { at } : {});
    const context = () => app.assistant().pageContext('Calendar');
    await waitFor(() =>
      expect(context().entities.map((entity) => entity.id)).toEqual(
        expect.arrayContaining(['standup', 'offsite', 'linus']),
      ),
    );
    return { ...app, context };
  }

  it('names the view, its days and what they show', async () => {
    const { context } = await renderShown();

    const page = context();
    expect(page.title).toBe('June 2026');
    expect(page.description).toMatch(/^The month view, from 2026-06-01 to 2026-07-12 /);
    expect(page.description).toContain('Standup');
    expect(page.description).toContain('Birthday of Linus');
    expect(page.entities.every((entity) => !entity.selected)).toBe(true);
    expect(page.actions.map((action) => action.name)).toEqual([
      'show_date',
      'switch_view',
      'open_event',
    ]);
  });

  it('shows a date and switches the view, leaving a search', async () => {
    const { assistant, router } = await renderShown();
    const query = () => new URLSearchParams(router.state.location.search);

    await act(() => assistant().runAction('switch_view', { view: 'week' }));
    expect(query().get('view')).toBe('week');
    await act(() => assistant().runAction('show_date', { date: '2026-12-24' }));
    expect(query().get('date')).toBe('2026-12-24');
    expect(query().get('view')).toBe('week');
    await expect(assistant().runAction('show_date', { date: 'Christmas' })).rejects.toThrow(
      /Invalid input/,
    );

    await act(() => router.navigate('/?view=agenda&q=budget'));
    await act(() => assistant().runAction('show_date', { date: '2026-06-17' }));
    expect(query().get('q')).toBeNull();
    expect(query().get('view')).toBe('agenda');
  });

  it('opens an event shown, as a click does, and says it is open', async () => {
    const { assistant, context } = await renderShown();

    await expect(assistant().runAction('open_event', refOf(budgetSync))).rejects.toThrow(
      'This event is not shown',
    );
    let output: unknown;
    await act(async () => {
      output = await assistant().runAction('open_event', refOf(standup));
    });
    expect(output).toMatchObject({ opened: 'Standup' });
    expect(await screen.findByRole('dialog')).toBeDefined();
    await waitFor(() =>
      expect(
        context()
          .entities.filter((entity) => entity.selected)
          .map((entity) => entity.id),
      ).toEqual(['standup']),
    );
    expect(context().description).toContain('Open: "Standup"');
  });
});
