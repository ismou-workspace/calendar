import { z } from 'zod';

/* Who is invited to an event, and what each answered. */

export const ANSWERS = ['needs-action', 'accepted', 'tentative', 'declined'] as const;
export const AnswerSchema = z.enum(ANSWERS);
export type Answer = z.infer<typeof AnswerSchema>;

/** What an invited person can say. */
export const REPLIES = ['accepted', 'tentative', 'declined'] as const;
export const ReplySchema = z.enum(REPLIES);
export type Reply = z.infer<typeof ReplySchema>;

export const MAX_GUESTS = 50;

const guest = {
  name: z.string().trim().min(1).max(200).nullable(),
  /** Lower case. What links a guest to a contact, and a contact to an event. */
  address: z.email().max(254).nullable(),
};

const named = ({ name, address }: { name: string | null; address: string | null }) =>
  name !== null || address !== null;

/** A guest as written: a name, an address, or both. */
export const EventGuestInputSchema = z
  .object(guest)
  .refine(named, { message: 'A guest has a name or an address.' });

export type EventGuestInput = z.input<typeof EventGuestInputSchema>;

/** A guest of an event. `answer` is what they replied; `null`: they weren't asked. */
export const EventGuestSchema = z
  .object({ ...guest, answer: AnswerSchema.nullable().default(null) })
  .refine(named, { message: 'A guest has a name or an address.' });

export type EventGuest = z.infer<typeof EventGuestSchema>;

/** The guests of an input: addresses in lower case, each once. */
export const GuestListSchema = z
  .array(EventGuestInputSchema)
  .max(MAX_GUESTS)
  .transform((guests) => {
    const seen = new Set<string>();
    return guests.flatMap(({ name, address }) => {
      const lower = address?.toLowerCase() ?? null;
      if (lower !== null) {
        if (seen.has(lower)) return [];
        seen.add(lower);
      }
      return [{ name, address: lower }];
    });
  });
