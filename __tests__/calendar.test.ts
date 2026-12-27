import { fromInvoice, fromPurchase, groupByDay, monthTotals, nextDueDay, openTotals } from '../src/lib/calendar';
import type { Invoice, PurchaseBalance } from '../src/lib/types';

const today = '2026-12-15';
const pur = (id: string, due_date: string | null, outstanding: number, paid_amount = 0): PurchaseBalance =>
  ({ purchase_id: id, business_id: 'b', shop_id: 's', invoice_number: id, purchase_date: '2026-12-01', due_date, created_at: '', total_amount: outstanding + paid_amount, paid_amount, outstanding });
const inv = (id: string, due_date: string, status: Invoice['status'], total: number, paid = 0): Invoice =>
  ({ id, business_id: 'b', customer_id: 'c', quotation_id: null, invoice_number: id, invoice_date: '2026-12-01', due_date, subtotal: total, discount_amount: 0, total_amount: total, paid_amount: paid, status, paid_on: null, terms_conditions: null, notes: null, customers: { customer_name: 'Kamal', phone: null, email: null, address: null } });

const entries = [
  fromPurchase(pur('p1', '2026-12-10', 100), 'Kandy', today),
  fromPurchase(pur('p2', '2026-12-20', 50, 50), 'Kandy', today),
  fromPurchase(pur('p3', null, 30), 'Galle', today),
  fromPurchase(pur('p4', '2026-12-20', 0, 80), 'Galle', today),
  fromInvoice(inv('i1', '2026-12-20', 'sent', 200, 20), today)!,
  fromInvoice(inv('i2', '2027-01-05', 'sent', 70), today)!,
];

test('only invoices given to the customer are on the calendar', () => {
  expect(fromInvoice(inv('d', '2026-12-20', 'draft', 5), today)).toBeNull();
  expect(fromInvoice(inv('c', '2026-12-20', 'cancelled', 5), today)).toBeNull();
  expect(fromInvoice(inv('x', '2026-12-01', 'sent', 200, 20), today)).toMatchObject({ kind: 'collect', status: 'overdue', outstandingCents: 18000, paidCents: 2000 });
});

test('statuses follow the due date', () => {
  expect(entries.map((e) => e.status)).toEqual(['overdue', 'partial', 'unpaid', 'paid', 'partial', 'unpaid']);
});

test('days group what is due, money to pay and to collect together', () => {
  expect(groupByDay(entries).get('2026-12-20')!.map((e) => e.id)).toEqual(['p2', 'p4', 'i1']);
  expect(groupByDay(entries).has('null')).toBe(false);
});

test('next due day skips paid entries and days before', () => {
  expect(nextDueDay(entries, '2026-12-11')).toBe('2026-12-20');
  expect(nextDueDay(entries, '2026-12-21')).toBe('2027-01-05');
  expect(nextDueDay(entries, '2027-01-06')).toBeNull();
});

test('month totals count only money still open', () => {
  expect(monthTotals(entries, '2026-12')).toMatchObject({ payCents: 15000, pay: 2, collectCents: 18000, collect: 1, overduePayCents: 0 });
});

test('this month also counts money overdue from earlier months, and shows records with no due date', () => {
  const E = (id: string, kind: 'pay' | 'collect', dueDate: string | null, cents: number) =>
    ({ id, kind, dueDate, name: 'x', number: id, totalCents: cents, paidCents: 0, outstandingCents: cents, status: 'unpaid' as const });
  const list = [E('a', 'pay', '2026-11-20', 4000), E('b', 'pay', '2026-12-28', 1000), E('c', 'pay', null, 700), E('d', 'collect', '2026-10-01', 2500),
    E('e', 'collect', '2027-01-05', 900), { ...E('f', 'pay', '2026-11-01', 300), outstandingCents: 0 }];
  expect(monthTotals(list, '2026-12', '2026-12-16')).toEqual({
    payCents: 5000, pay: 2, collectCents: 2500, collect: 1, overduePayCents: 4000, overdueCollectCents: 2500,
    noDatePayCents: 700, noDatePay: 1, noDateCollectCents: 0, noDateCollect: 0,
  });
  // Another month: only what falls due in it.
  expect(monthTotals(list, '2027-01', '2026-12-16')).toMatchObject({ payCents: 0, collectCents: 900, overdueCollectCents: 0 });
});

test('open totals, overdue and records without a due date', () => {
  expect(openTotals(entries)).toEqual({ payCents: 18000, overduePayCents: 10000, overduePay: 1, collectCents: 25000, overdueCollectCents: 0, overdueCollect: 0, noDueDate: 1 });
});
