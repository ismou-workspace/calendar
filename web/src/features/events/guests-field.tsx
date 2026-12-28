import { type EventGuestInput, MAX_GUESTS } from '@ismou-workspace/calendar-contracts';
import { Field, GuestChip, List, Row } from '@ismou-workspace/ui';
import { useState } from 'react';
import { z } from 'zod';
import { useMessages } from '../../translations';
import type { ContactEntity } from '../model/entities';
import { contactName } from '../model/use-birthdays';

const SUGGESTIONS = 5;

/** What was typed as a guest: an address stays one, anything else is a name. */
export function typedGuest(text: string): EventGuestInput {
  const value = text.trim();
  return z.email().safeParse(value).success
    ? { name: null, address: value.toLowerCase() }
    : { name: value.slice(0, 200), address: null };
}

const words = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The guests as chips, then a field suggesting contacts from two letters. */
export function GuestsField({
  guests,
  onChange,
  contacts,
  note,
}: {
  guests: EventGuestInput[];
  onChange: (guests: EventGuestInput[]) => void;
  contacts: readonly ContactEntity[];
  /** Who will hear of it, when the app won't ask. */
  note?: string | undefined;
}) {
  const t = useMessages();
  const [text, setText] = useState('');
  const full = guests.length >= MAX_GUESTS;
  const taken = new Set(guests.map((guest) => guest.address ?? guest.name));
  const add = (guest: EventGuestInput) => {
    setText('');
    if (!full && !taken.has(guest.address ?? guest.name)) onChange([...guests, guest]);
  };
  const asked = words(text.trim());
  const suggestions =
    asked.length < 2
      ? []
      : contacts
          .filter((contact) =>
            [contactName(contact), ...contact.data.emails.map((email) => email.address)].some(
              (value) => words(value).includes(asked),
            ),
          )
          .slice(0, SUGGESTIONS);
  return (
    <div className="grid gap-2">
      {guests.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {guests.map((guest, index) => {
            const label = guest.name ?? (guest.address as string);
            return (
              <GuestChip
                key={guest.address ?? label}
                name={label}
                onRemove={() => onChange(guests.filter((_, at) => at !== index))}
              />
            );
          })}
        </div>
      )}
      <Field
        label={t.form.guests}
        placeholder={t.form.guestsHint}
        value={text}
        disabled={full}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !text.trim() || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          add(typedGuest(text));
        }}
        onBlur={(event) => {
          // Choosing a suggestion moves the focus there, not away.
          if (event.relatedTarget?.closest('[data-suggestions]')) return;
          if (text.trim()) add(typedGuest(text));
        }}
      />
      {note && guests.length > 0 && <p className="text-grey text-small">{note}</p>}
      {suggestions.length > 0 && (
        <div data-suggestions>
          <List>
            {suggestions.map((contact) => {
              const address = contact.data.emails[0]?.address;
              return (
                <Row
                  key={contact.id}
                  media={{ person: { name: contactName(contact) } }}
                  title={contactName(contact)}
                  {...(address && { detail: address })}
                  onOpen={() =>
                    add({ name: contactName(contact), address: address?.toLowerCase() ?? null })
                  }
                />
              );
            })}
          </List>
        </div>
      )}
    </div>
  );
}
