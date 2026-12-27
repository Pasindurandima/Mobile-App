import { fitLogo, nameFromFile, PartnerLogo } from '../src/lib/partners';
import { DEFAULT_QUOTE_SETTINGS, parseQuoteSettings } from '../src/lib/quoteSettings';
import { invoiceHtml, quotationHtml } from '../src/lib/quotationHtml';

const biz = { id: 'b', business_name: 'SecU Engineering', owner_id: 'u', currency_code: 'LKR', phone: '077', address: 'Kandy' };
const quote = { id: 'q', business_id: 'b', customer_id: 'c', quotation_number: 'Q1', quotation_date: '2026-01-01', valid_until: '2026-01-08',
  subtotal: 100, discount_amount: 0, total_amount: 100, status: 'draft' as const, terms_conditions: null, notes: null, customers: null };
const item = { id: 'i', product_name: 'Camera', description: null, quantity: 1, unit_price: 100, discount_amount: 0, line_total: 100 };
const P = (id: string, name: string, width: number, height: number, position: number, logo = 'data:image/png;base64,AAAA'): PartnerLogo => ({ id, name, logo, width, height, position });
const partners = [P('2', 'EZVIZ', 200, 200, 1), P('1', 'Hikvision', 600, 100, 0), P('3', 'Bad"><script>', 10, 10, 2, 'javascript:alert(1)')];
const page = (s: object = {}) => quotationHtml(biz, quote, [item], { logo: null, settings: { ...DEFAULT_QUOTE_SETTINGS, ...s }, partners });

test('logos fit the same box and keep their shape', () => {
  expect(fitLogo(600, 100)).toEqual({ w: 120, h: 20 }); // wide word mark: limited by width
  expect(fitLogo(200, 200)).toEqual({ w: 34, h: 34 }); // square mark: limited by height
  expect(fitLogo(0, 0)).toEqual({ w: 34, h: 34 });
});

test('a brand name is guessed from the file name', () => {
  expect(nameFromFile('hikvision-logo_2.png')).toBe('Hikvision');
  expect(nameFromFile('EZVIZ logo transparent.PNG')).toBe('EZVIZ');
  expect(nameFromFile('dahua_technology.jpg')).toBe('Dahua Technology');
  expect(nameFromFile(null)).toBe('');
});

test('the strip is at the bottom, in order, sized, and only real images', () => {
  const html = page();
  expect(html.indexOf('class="partners"')).toBeGreaterThan(html.indexOf('class="foot"'));
  expect(html.indexOf('alt="Hikvision"')).toBeLessThan(html.indexOf('alt="EZVIZ"'));
  expect(html).toContain('width="120" height="20"');
  expect(html).toContain('AUTHORISED DEALER FOR'.toLowerCase().replace(/^./, 'A'));
  expect(html).not.toContain('javascript:');
  expect(html).not.toContain('<script>');
});

test('the strip follows the settings', () => {
  expect(page({ showPartners: false })).not.toContain('class="partners');
  expect(page({ partnersGrey: true })).toContain('class="partners grey"');
  expect(page({ partnersTitle: '' })).not.toContain('class="ptitle"');
  expect(quotationHtml(biz, quote, [item], { logo: null, settings: DEFAULT_QUOTE_SETTINGS })).not.toContain('class="partners');
  const inv = invoiceHtml(biz, { ...quote, invoice_number: 'INV-1', invoice_date: '2026-01-01', due_date: '2026-01-10', paid_amount: 0, paid_on: null, quotation_id: null, status: 'sent' },
    [item], { logo: null, settings: DEFAULT_QUOTE_SETTINGS, partners });
  expect(inv).toContain('alt="Hikvision"');
});

test('saved settings keep the partner choices', () => {
  expect(parseQuoteSettings({ showPartners: false, partnersTitle: '  Our brands  ', partnersGrey: true }))
    .toMatchObject({ showPartners: false, partnersTitle: 'Our brands', partnersGrey: true });
  expect(parseQuoteSettings({})).toMatchObject({ showPartners: true, partnersTitle: 'Authorised dealer for', partnersGrey: false });
});
