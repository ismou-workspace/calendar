# Calendar

The calendar app provides `calendar.calendar` and `calendar.event` (an event's parent is its calendar), and shows the calendars and events of every provider the same way: its own, a Google account's, and those shared with the account.

## Calendars and events

- A repeating event is one row with its rule (`Recurrence`, a subset of RFC 5545 that the interface edits) and the starts of its removed occurrences. Lists take a range (`from`, `to`), a search (`search`) or addresses (`with`), and return series whole; the web client expands them with `expandOccurrences` (`@ismou-workspace/calendar-contracts`, on `rrule`), on wall-clock time of the event's time zone (9:00 stays 9:00 across daylight saving). The event's own start is always its first occurrence, counted in its count, as Google takes a rule (a weekly series started on a Monday and repeating on Tuesdays still happens that Monday).
- One occurrence can be changed or removed alone, where the provider implements it: `update-occurrence` adds it to the series' exceptions and stores a detached event naming its series; `delete-occurrence` adds the exception only; `restore-occurrence` takes either back. Changing the times or the rule of a whole series drops its exceptions.
- `trash` and `restore` are what Undo calls: trashed calendars and events leave every list at once, and are deleted for good after 24 hours. There is no visible trash.
- A new calendar is created at a provider the account picks among those that take its calendars; a new event goes into any calendar the account may write, whatever its provider.
- A calendar is shared whole (reader, editor, manager) or by its busy times only (`calendar.availability`, the same id). An event can also be shared alone by its owner.
- Each account keeps its own colour of a calendar it doesn't own (`personalize`), and its own reminder of an event (`remind`). Only events stored here are reminded, as notifications of the core.
- The **Birthdays** calendar is not stored: the web client lists the account's `contacts.contact` from every provider and shows each birthday as an all-day event every year. Without `contacts.contact:read` it is absent and the rest works. The Android Calendar app shows it too.
- The calendar app serves its calendars, events and busy times as a provider (each entity's `url` is its web page), and drops an account's data when the account is deleted.
- **Searching**: a list given `search` answers the events at any date whose title, location, notes or guests hold every word, in lower case and without accents (`eventSearchRank`): events to come soonest first, then past ones latest first, those matching by their title before the others, `MAX_EVENT_SEARCH_RESULTS` at most per provider.
- **Preferences** (week start, event length, birthdays and their colour, default reminder, time zone, hidden calendars) are the account's, kept by this server (`/api/preferences`, topic `preferences`) and edited on the page or in the core's settings.
- **Live updates** (see the SDK's [Live updates](https://github.com/ismou-workspace/sdk/blob/main/docs/architecture/live-updates.md)): the core's provider routes report every change of a calendar or an event themselves; the app reports what they can't see (a deleted calendar's events, busy times, the purge, preferences).

## Web client

Four places under the platform's frame: **Week** (one day, Monday to Friday or the whole week; drag to create, move or stretch, with Undo), **Month**, **Upcoming** (grouped by day, search results with events to come before past ones) and **Calendars**. A phone shows one day under its week's strip.

- Every write is done at once and offers Undo where the provider can take it back. What a calendar or an event offers follows the provider's operations, the access the account holds and the permissions the app received; a source granted for reading only offers no write and says how to grant more.
- A press on an event opens its detail over the page, at an address (`event`, `start`). `/new`, `/new?text=…&date=…&time=…` and `/new?url=web%2Bevent%3A…` open New event over the week, and never create by themselves.
- Moving an event to a calendar of the same provider and owner, reached the same way, is an update with the new parent; anywhere else it is created there, then deleted here, after saying what would be lost. A received event is not moved.
- Export of one calendar (`export`, a read) is the whole calendar, every event whatever its date, into one `.ics`, made by the server.
- The bar is told the page's place, dates and time zone and the events shown. It may show a date (`show_date`), switch the view (`switch_view`) and open an event (`open_event`). A phrase typed in it ("Dentist Thursday 16:00", French or English) adds the event to the default calendar, with Undo. It changes data through the core's entity operations, never through the page.

## Guests and invitations

The calendar app never writes an email itself: it hands each message to whoever sends mail (the `send` action of `calendar.invitation`, which Mail handles), and reads the invitations of emails through `mail.invitation`, whose actions it handles.

**What leaves the server, and when.** Only what the person asked to send: **Send** when saving, moving or deleting an event with guests, an answer to an invitation, or an assistant's action they confirmed (which then has no undo). Adding or editing guests sends nothing by itself; `untold` says the guests haven't received the last change. A message goes to the guests it concerns (at most 50 addresses) from the owner's own mailbox, and holds the event's title, times, repetition, place, description and guests with their answers. It is not held and can't be taken back. Only the owner sends: someone the calendar is shared with cannot. A message that can't go is tried again for two days, then the owner is told and the event stays `untold`.

**What is trusted.** An email is hostile input: at most 256 KB of its `.ics` is read, its repetitions and events are bounded, and nothing of it is followed or fetched.

- A new invitation is filed by itself only when Mail says so (`autoFile`: not in the spam, not a Gmail mailbox), its sender is authenticated and the person is among its guests; it is "to answer", and never emails anything. One sender has at most 50 events waiting for an answer this way. Otherwise the person adds it from the email.
- A change or a cancellation applies only when it comes from the same organizer, authenticated, with a newer `SEQUENCE` (or `DTSTAMP`). It never touches an event of the person's own.
- An answer changes only the answer of the guest who sent it, on an event of the person's own.
- A received event's content is the organizer's: editing it answers `409`. The person answers it or removes it.
- A share gives an email to read, never the reader's calendar to its sender.

**`.ics` files.** A calendar imports one (`import`, at most 5 MB and 5,000 events): events already there are updated when the file's are newer, skipped otherwise; an untitled one gets a title; one whose repetition rule the app can't express keeps its first date, and is counted (`simplified`). Nothing is sent. `undo-import` removes what an import added. `export` writes each event's `UID`, organizer and guests' answers, so another program reads them as the same events.
