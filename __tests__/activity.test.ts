import { buildActivity, dayMoney, daySections } from '../src/lib/activity';

const day = '2026-12-10';
const map = buildActivity({
  purchases: [{ purchase_id: 'p1', business_id: 'b', shop_id: 's1', invoice_number: '0001', purchase_date: day, due_date: null, created_at: '', total_amount: 5000, paid_amount: 0, outstanding: 5000 }],
  shopNames: new Map([['s1', 'Kandy Wholesale']]),
  payments: [
    { id: 'y1', shop_id: 's1', amount: 1000, payment_method: 'cash', payment_date: `${day}T06:00:00Z`, reference_number: null, notes: null, status: 'active', reversal_reason: null, shops: { shop_name: 'Kandy Wholesale' } },
    { id: 'y2', shop_id: 's1', amount: 700, payment_method: 'cheque', payment_date: `${day}T07:00:00Z`, reference_number: null, notes: null, status: 'reversed', reversal_reason: 'x', shops: { shop_name: 'Kandy Wholesale' } },
  ],
  invoices: [
    { id: 'i1', business_id: 'b', customer_id: 'c', quotation_id: null, invoice_number: 'INV-1', invoice_date: day, due_date: day, subtotal: 300, discount_amount: 0, total_amount: 300, paid_amount: 0, status: 'sent', paid_on: null, terms_conditions: null, notes: null, customers: { customer_name: 'Saman', phone: null, email: null, address: null } },
    { id: 'i2', business_id: 'b', customer_id: 'c', quotation_id: null, invoice_number: 'INV-2', invoice_date: day, due_date: day, subtotal: 300, discount_amount: 0, total_amount: 300, paid_amount: 0, status: 'draft', paid_on: null, terms_conditions: null, notes: null, customers: null },
  ],
  received: [{ id: 'r1', amount: 250, payment_method: 'bank_transfer', paid_on: day, status: 'active', invoice_id: 'i1', invoices: { invoice_number: 'INV-1', customers: { customer_name: 'Saman' } } }],
  orders: [{ id: 'o1', business_id: 'b', channel: 'Daraz', payment_type: 'platform', order_number: '123', order_date: '2026-12-08', status: 'delivered', customer_name: null, customer_phone: null, delivery_address: null, courier: null, tracking_number: null, delivery_charge: 0, total_amount: 900, payout_amount: 800, payout_on: day, notes: null, created_at: '' }],
});

test('a day collects what happened, drafts left out', () => {
  expect(map.get(day)!.map((i) => `${i.kind}:${i.id}`)).toEqual(['purchase:p1', 'supplier_payment:y1', 'supplier_payment:y2', 'invoice:i1', 'received:r1', 'payout:o1-payout']);
  expect(map.get('2026-12-08')!.map((i) => i.kind)).toEqual(['order']);
});

test('sections come in a fixed order, and reversed payments do not count', () => {
  const s = daySections(map.get(day)!);
  expect(s.map((x) => [x.kind, x.items.length, x.cents])).toEqual([['received', 1, 25000], ['payout', 1, 80000], ['supplier_payment', 2, 100000], ['purchase', 1, 500000], ['invoice', 1, 30000]]);
});

test('money in and out for the day', () => {
  expect(dayMoney(map.get(day)!)).toEqual({ inCents: 105000, outCents: 100000 });
});
