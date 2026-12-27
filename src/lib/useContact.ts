import { Linking } from 'react-native';
import { useToast } from '../components/toast';
import { useBusiness } from '../context/BusinessContext';
import { countryCodeFor, telUrl, toInternational, whatsAppUrl } from './phone';

/** Call / WhatsApp actions. Shows a message instead of opening an app when the number is missing or invalid. */
export function useContact() {
  const toast = useToast();
  const { currency } = useBusiness();

  async function open(phone: string | null, makeUrl: (e164: string) => string, failed: string) {
    const r = toInternational(phone, countryCodeFor(currency));
    if (!r.ok) { toast.show(r.reason, 'error'); return; }
    // openURL rejects when no app can handle the link (e.g. a tablet without a dialer).
    try { await Linking.openURL(makeUrl(r.e164)); } catch { toast.show(failed, 'error'); }
  }
  return {
    call: (phone: string | null) => open(phone, telUrl, 'This device cannot make phone calls.'),
    /** `text` is only typed in for the user. They still press send in WhatsApp. */
    whatsApp: (phone: string | null, text?: string) => open(phone, (e164) => whatsAppUrl(e164, text), 'Could not open WhatsApp.'),
  };
}
