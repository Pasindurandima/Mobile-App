import { contrastWithWhite, DEFAULT_QUOTE_SETTINGS, parseQuoteSettings, QUOTE_COLORS, quotePalette, TERMS_PX } from '../src/lib/quoteSettings';
import { quotationHtml } from '../src/lib/quotationHtml';

const biz = { id: 'b', business_name: 'A & B <Stores>', owner_id: 'u', currency_code: 'LKR', phone: '077', address: 'Kandy' };
const quote = {
  id: 'q', business_id: 'b', customer_id: 'c', quotation_number: 'Q1', quotation_date: '2026-01-01', valid_until: '2026-01-08',
  subtotal: 100, discount_amount: 0, total_amount: 100, status: 'draft' as const, terms_conditions: null, notes: null, customers: null,
};
const item = { id: 'i', product_name: 'Pen', description: null, quantity: 1, unit_price: 100, discount_amount: 0, line_total: 100 };
const logo = 'data:image/png;base64,AAAA';
const make = (s: object, items = [item], l: string | null = logo) => quotationHtml(biz, quote, items, { logo: l, settings: { ...DEFAULT_QUOTE_SETTINGS, ...s } });

describe('parseQuoteSettings', () => {
  test('missing or broken data gives the standard design', () => {
    for (const raw of [null, undefined, 'x', [], {}, { layout: 'x', color: 'red;}', validDays: 0, title: '  ', showLogo: 'no' }]) {
      expect(parseQuoteSettings(raw)).toEqual(DEFAULT_QUOTE_SETTINGS);
    }
  });
  test('valid choices are kept, and empty terms stay empty', () => {
    expect(parseQuoteSettings({ layout: 'modern', color: '#abcdef', terms: '', validDays: 30, showLogo: false }))
      .toEqual({ ...DEFAULT_QUOTE_SETTINGS, layout: 'modern', color: '#ABCDEF', terms: '', validDays: 30, showLogo: false });
  });
});

describe('quotation colours', () => {
  test('every offered colour is readable with white text', () => QUOTE_COLORS.forEach((c) => expect(contrastWithWhite(c)).toBeGreaterThan(4.5)));
  test('a very light colour switches to dark text', () => expect(quotePalette('#FFFF00')).toMatchObject({ onFill: '#111827', ink: '#111827' }));
});

describe('quotationHtml', () => {
  test('includes the logo, and escapes the business name', () => {
    expect(make({})).toContain(`src="${logo}"`);
    expect(make({})).toContain('A &amp; B &lt;Stores&gt;');
  });
  test('the name is shown when there is no logo, even if switched off', () => {
    expect(make({ showName: false })).not.toContain('<h1>A &amp;');
    expect(make({ showName: false }, [item], null)).toContain('<h1>A &amp;');
    expect(make({ showName: false, showLogo: false })).toContain('<h1>A &amp;');
  });
  test('a hidden discount column comes back when an item has a discount', () => {
    expect(make({ showDiscount: false })).not.toContain('Discount');
    expect(make({ showDiscount: false }, [{ ...item, discount_amount: 5 }])).toContain('Discount');
  });
});

describe('terms text size', () => {
  const biz = { id: 'b', business_name: 'Shop', owner_id: 'u', currency_code: 'LKR', phone: null, address: null };
  const q = { id: 'q', business_id: 'b', customer_id: null, quotation_number: 'QT-1', quotation_date: '2026-01-01', valid_until: '2026-01-08', subtotal: 1, discount_amount: 0, total_amount: 1, status: 'sent', terms_conditions: 'Prices are valid until the date shown.', notes: null, customers: null } as unknown as Parameters<typeof quotationHtml>[1];
  test('defaults to medium, and a bad saved value falls back to it', () => {
    expect(parseQuoteSettings({}).termsSize).toBe('medium');
    expect(parseQuoteSettings({ termsSize: 'huge' }).termsSize).toBe('medium');
    expect(parseQuoteSettings({ termsSize: 'small' }).termsSize).toBe('small');
  });
  test('the chosen size is used for the terms, and iPhone text autosizing is off', () => {
    const page = (termsSize: 'small' | 'large') => quotationHtml(biz, q, [], { logo: null, settings: { ...DEFAULT_QUOTE_SETTINGS, termsSize } });
    expect(page('small')).toContain(`.terms{font-size:${TERMS_PX.small}px`);
    expect(page('large')).toContain(`.terms{font-size:${TERMS_PX.large}px`);
    expect(page('small')).toContain('<div class="box terms"><b>Terms &amp; conditions</b>');
    expect(page('small')).toContain('-webkit-text-size-adjust:100%');
  });
});
