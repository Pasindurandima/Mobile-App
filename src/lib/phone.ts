// Phone number checks for the Call and WhatsApp buttons. No React Native imports, so it is easy to test.

export type PhoneResult = { ok: true; e164: string } | { ok: false; reason: string };

/** Local numbers ("077...") can only be completed when we know the country. LKR businesses are in Sri Lanka. */
export const countryCodeFor = (currency: string): string | null => (currency === 'LKR' ? '94' : null);

/**
 * Turns a saved phone number into international form, e.g. "077 123 4567" -> "+94771234567".
 * Numbers starting with + or 00 are kept as they are, whatever the country.
 */
export function toInternational(raw: string | null | undefined, countryCode: string | null): PhoneResult {
  const text = (raw ?? '').trim();
  if (!text) return { ok: false, reason: 'No phone number is saved.' };
  const invalid: PhoneResult = { ok: false, reason: `"${text}" is not a valid phone number. Use Edit to correct it.` };
  if (!/^\+?[\d\s().-]+$/.test(text)) return invalid;

  const digits = text.replace(/\D/g, '');
  let full: string;
  if (text.startsWith('+')) full = digits;
  else if (digits.startsWith('00')) full = digits.slice(2);
  else if (countryCode === '94' && digits.length === 11 && digits.startsWith('94')) full = digits;
  else if (!countryCode) return { ok: false, reason: 'Add the country code to this number, for example +94 77 123 4567.' };
  else full = countryCode + digits.replace(/^0/, '');

  if (full.startsWith('94')) {
    full = full.replace(/^940/, '94'); // "+94 077..." written with the extra local 0
    if (full.length !== 11) return invalid; // Sri Lanka: 94 + 9 digits
  }
  // International standard (E.164): at most 15 digits, never starting with 0.
  if (full.length < 8 || full.length > 15 || full.startsWith('0')) return invalid;
  return { ok: true, e164: `+${full}` };
}

export const telUrl = (e164: string) => `tel:${e164}`;
/** Opens a chat with the number. Nothing is sent: the user types and sends the message in WhatsApp. */
export const whatsAppUrl = (e164: string, text?: string) => `https://wa.me/${e164.slice(1)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
