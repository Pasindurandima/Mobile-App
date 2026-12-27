import { invoiceError, invoiceState, invoiceTotals, isCharge, owedCents, planPayment } from '../src/lib/invoices';
import { billedUnitPrice, invoiceHtml, quotationHtml } from '../src/lib/quotationHtml';
import { DEFAULT_QUOTE_SETTINGS, parseQuoteSettings } from '../src/lib/quoteSettings';
import type { Invoice } from '../src/lib/types';

const inv = (extra: Partial<Invoice> = {}): Invoice => ({
  id: 'i', business_id: 'b', customer_id: 'c', quotation_id: null, invoice_number: 'INV-2026-001', invoice_date: '2026-01-01', due_date: '2026-01-15',
  subtotal: 100, discount_amount: 0, total_amount: 100, paid_amount: 0, status: 'sent', paid_on: null, terms_conditions: null, notes: null, customers: null, ...extra,
});

describe('invoiceState', () => {
  test('a sent invoice is overdue only after the due date', () => {
    expect(invoiceState(inv(), '2026-01-14')).toBe('unpaid');
    expect(invoiceState(inv(), '2026-01-15')).toBe('unpaid');
    expect(invoiceState(inv(), '2026-01-16')).toBe('overdue');
  });
  test('some money received is partly paid, until it is late', () => {
    expect(invoiceState(inv({ paid_amount: 40 }), '2026-01-10')).toBe('partial');
    expect(invoiceState(inv({ paid_amount: 40 }), '2026-02-10')).toBe('overdue');
  });
  test('other statuses are never overdue', () => {
    for (const status of ['draft', 'paid', 'cancelled'] as const) expect(invoiceState(inv({ status }), '2030-01-01')).toBe(status);
  });
});

test('invoiceTotals: drafts and cancelled invoices are left out, part payments are subtracted', () => {
  const list = [inv({ total_amount: 0.3, paid_amount: 0.1 }), inv({ total_amount: 0.2, due_date: '2026-03-01' }), inv({ status: 'paid', total_amount: 50, paid_amount: 50 }), inv({ status: 'draft' }), inv({ status: 'cancelled' })];
  expect(invoiceTotals(list, '2026-02-01')).toEqual({ soldCents: 5050, paidCents: 5010, owedCents: 40, unpaid: 2, overdue: 1 });
  expect(owedCents(inv({ status: 'draft' }))).toBe(0);
});

describe('planPayment', () => {
  test('full payment, with change to give back', () => {
    expect(planPayment('full', '100', 10000)).toEqual({ receivedCents: 10000, changeCents: 0, restCents: 0, error: null });
    expect(planPayment('full', '5,000', 450050)).toMatchObject({ receivedCents: 450050, changeCents: 49950, error: null });
    expect(planPayment('full', '99.99', 10000).error).toMatch(/Part payment/);
  });
  test('part payment leaves the rest', () => {
    expect(planPayment('part', '40.10', 10000)).toEqual({ receivedCents: 4010, changeCents: 0, restCents: 5990, error: null });
    expect(planPayment('part', '100', 10000).error).toMatch(/Full payment/);
  });
  test('credit needs no amount, the others do', () => {
    expect(planPayment('credit', '', 10000)).toMatchObject({ receivedCents: 0, restCents: 10000, error: null });
    for (const bad of ['', '0', '-1', 'abc', '1.234']) expect(planPayment('part', bad, 10000).error).toMatch(/Enter the amount/);
  });
});

test('charges are recognised, so they stay out of the product catalog', () => {
  expect(isCharge(' installation CHARGE ')).toBe(true);
  expect(isCharge('Camera')).toBe(false);
});

describe('invoiceHtml', () => {
  const biz = { id: 'b', business_name: 'Shop', owner_id: 'u', currency_code: 'LKR', phone: null, address: null };
  const item = { id: 'x', product_name: '<b>Pen</b>', description: null, quantity: 1, unit_price: 100, discount_amount: 0, line_total: 100 };
  const html = (i: Invoice) => invoiceHtml(biz, i, [item], { logo: null, settings: { ...DEFAULT_QUOTE_SETTINGS, title: 'PRICE QUOTE' } });
  test('says invoice, not quotation', () => {
    expect(html(inv())).toContain('<h1>INVOICE</h1>');
    expect(html(inv())).toContain('Please pay by 2026-01-15.');
    expect(html(inv())).not.toMatch(/quotation|PRICE QUOTE|Status/i);
    expect(html(inv())).toContain('&lt;b&gt;Pen');
  });
  test('a part payment shows what was paid and the balance', () => {
    const page = html(inv({ paid_amount: 40 }));
    expect(page).toMatch(/Paid<\/b>[\s\S]*40\.00[\s\S]*Balance to pay[\s\S]*60\.00/);
    expect(html(inv())).not.toContain('Balance to pay');
  });
  test('a price lowered from 200 to 150 shows 150 as the unit price and 50 as the discount', () => {
    const cam = { id: 'c', product_name: 'h9c', description: null, quantity: 1, unit_price: 200, discount_amount: 50, line_total: 150 };
    const page = invoiceHtml(biz, inv({ subtotal: 150, total_amount: 150 }), [cam]);
    const row = page.slice(page.indexOf('h9c'), page.indexOf('</tr>', page.indexOf('h9c')));
    expect(row.match(/LKR [\d,.]+/g)).toEqual(['LKR 150.00', 'LKR 50.00', 'LKR 150.00']);
    expect(page).not.toContain('200.00');
  });
  test('a raised price (250) shows only that price, with no discount', () => {
    const cam = { id: 'c', product_name: 'h9c', description: null, quantity: 1, unit_price: 250, discount_amount: 0, line_total: 250 };
    const page = invoiceHtml(biz, inv({ subtotal: 250, total_amount: 250 }), [cam]);
    const row = page.slice(page.indexOf('h9c'), page.indexOf('</tr>', page.indexOf('h9c')));
    expect(row.match(/LKR [\d,.]+/g)).toEqual(['LKR 250.00', 'LKR 250.00']);
    expect(row).toContain('<td class="r">-</td>');
  });
  test('billedUnitPrice: price after the discount, per unit', () => {
    expect(billedUnitPrice({ quantity: 2, unit_price: 200, discount_amount: 100, line_total: 300 })).toBe(150);
    expect(billedUnitPrice({ quantity: 3, unit_price: 100, discount_amount: 0, line_total: 300 })).toBe(100);
  });
  test('paid and cancelled invoices say so', () => {
    expect(html(inv({ status: 'paid', paid_on: '2026-01-10' }))).toMatch(/PAID[\s\S]*Paid on 2026-01-10/);
    expect(html(inv({ status: 'cancelled' }))).toMatch(/CANCELLED[\s\S]*No payment is due/);
  });
  test('quotations keep their own heading and footer', () => {
    const q = { ...inv(), quotation_number: 'QT-1', quotation_date: '2026-01-01', valid_until: '2026-01-08', status: 'sent' as const };
    const page = quotationHtml(biz, q, [item]);
    expect(page).toContain('<h1>QUOTATION</h1>');
    expect(page).toContain('Valid until 2026-01-08.');
  });
});

test('invoice defaults are read from the saved settings', () => {
  expect(parseQuoteSettings({ invoiceTerms: ' Bank: 123 ', invoiceDays: 30 })).toMatchObject({ invoiceTerms: 'Bank: 123', invoiceDays: 30, validDays: 7 });
  expect(parseQuoteSettings({ invoiceDays: 0 }).invoiceDays).toBe(14);
});

test('a missing table is explained, other errors are kept', () => {
  expect(invoiceError("Could not find the table 'public.invoices' in the schema cache")).toContain('007_invoices.sql');
  expect(invoiceError('Could not find the function public.record_invoice_payment(p_invoice) in the schema cache')).toContain('008_invoice_payments.sql');
  expect(invoiceError('Customer not found')).toBe('Customer not found');
});
