import { useLocale } from '@ismou-workspace/translations/react';
import { useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { CALENDAR_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import type { DialogData } from '../events/use-dialog-data';
import { prefillOfAddress } from './address-prefill';
import { useCalendarDialogs } from './calendar-dialogs';

/** `/new` opens New event over the week, once per address, filled by what it carries. */
export function useAddressedDialog({ ready, data }: { ready: boolean; data: DialogData }) {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const dialogs = useCalendarDialogs();
  const navigate = useNavigate();
  const locale = useLocale();
  const t = useMessages();
  const address = `${pathname}?${params}`;
  // Once per address: the dialogs are stable, the address is what asks.
  useEffect(() => {
    if (pathname !== CALENDAR_WEB_PATHS.new || !ready) return;
    dialogs.newEvent(
      prefillOfAddress(params, {
        zone: data.zone,
        eventLength: data.preferences.eventLength,
        language: locale.startsWith('fr') ? 'fr' : 'en',
        contacts: data.contacts.contacts,
        fallbackTitle: t.frame.newEvent,
      }),
      () => navigate(CALENDAR_WEB_PATHS.week, { replace: true }),
    );
  }, [address, ready]);
}
