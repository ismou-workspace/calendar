import { useHasPermission } from '@ismou-workspace/app-react';
import { CONTACT_TYPE_ID, ContactSchema } from '@ismou-workspace/contacts-contracts';
import { typePermission } from '@ismou-workspace/contracts';
import type { ContactEntity } from './entities';
import { useValidEntities } from './use-valid-entities';

const NONE: ContactEntity[] = [];

/** The contacts of every provider, which birthdays and guests come from, once they may be read. */
export function useContacts() {
  const canRead = useHasPermission(typePermission(CONTACT_TYPE_ID, 'read'));
  const query = useValidEntities(CONTACT_TYPE_ID, ContactSchema, {}, { enabled: canRead });
  return {
    canRead,
    contacts: (query.data?.entities ?? NONE) as ContactEntity[],
    providers: query.data?.providers ?? [],
  };
}

export const contactName = ({ data }: ContactEntity): string =>
  data.fullName || `${data.firstName} ${data.lastName}`.trim();
