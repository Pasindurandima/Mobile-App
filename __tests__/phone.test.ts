import { countryCodeFor, telUrl, toInternational, whatsAppUrl } from '../src/lib/phone';

const e164 = (raw: string, cc: string | null = '94') => {
  const r = toInternational(raw, cc);
  return r.ok ? r.e164 : null;
};

describe('toInternational', () => {
  test('Sri Lankan numbers in every common style give the same result', () => {
    for (const n of ['0771234567', '077 123 4567', '077-123-4567', '+94 77 123 4567', '0094771234567', '94771234567', '771234567', '+94 077 123 4567']) {
      expect(e164(n)).toBe('+94771234567');
    }
  });
  test('landlines work', () => expect(e164('011 234 5678')).toBe('+94112345678'));
  test('foreign numbers with a country code are kept', () => {
    expect(e164('+1 (415) 555-0100')).toBe('+14155550100');
    expect(e164('+919876543210', null)).toBe('+919876543210');
  });
  test('missing, short, long and non-numeric values are rejected', () => {
    for (const n of ['', '   ', '077', '07712345678', 'call me', '+', '+1234567890123456']) expect(e164(n)).toBeNull();
    expect(toInternational(null, '94').ok).toBe(false);
  });
  test('a local number needs a country code outside Sri Lanka', () => {
    expect(countryCodeFor('LKR')).toBe('94');
    expect(countryCodeFor('USD')).toBeNull();
    expect(e164('0771234567', null)).toBeNull();
  });
});

test('links open the dialer and a WhatsApp chat without any message text', () => {
  expect(telUrl('+94771234567')).toBe('tel:+94771234567');
  expect(whatsAppUrl('+94771234567')).toBe('https://wa.me/94771234567');
});
