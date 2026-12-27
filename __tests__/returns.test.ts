import { claimDays, claimMessage, claimSearch, matchesFilter, WarrantyClaim } from '../src/lib/claims';
import { summarizeIncome } from '../src/lib/income';
import { returnLines, returnSplit, SalesReturn, unitValueCents } from '../src/lib/returns';
import { pickSaleUnit } from '../src/lib/scan';

const inv = { subtotal: 25000, total_amount: 24000, paid_amount: 10000 };
const line = (line_no: number, product_name: string, quantity: number, unit_price: number, discount_amount = 0) =>
  ({ id: `l${line_no}`, line_no, product_name, description: null, quantity, unit_price, discount_amount, line_total: quantity * unit_price - discount_amount });
const ret = (over: Partial<SalesReturn>): SalesReturn => ({ id: 'r', business_id: 'b', return_number: 'RET-0001', invoice_id: 'i', customer_id: 'c', return_date: '2026-12-01', reason: null,
  value_amount: 0, credit_amount: 0, refund_amount: 0, refund_method: null, status: 'done', void_reason: null, created_at: '', ...over });

describe('returns', () => {
  test('a unit is worth its share of the invoice total, after both discounts', () => {
    // 2 x 12500 = 25000, invoice discount 1000: each unit is worth 12000.
    expect(unitValueCents(line(1, 'Cam', 2, 12500), inv)).toBe(1200000);
    expect(unitValueCents(line(1, 'Cam', 2, 12500), { subtotal: 0, total_amount: 0 })).toBe(0);
  });

  test('lines know how much can still come back; void returns do not count', () => {
    const earlier = [ret({ sales_return_items: [{ id: 'x', return_id: 'r', line_no: 1, product_name: 'Cam', quantity: 1, unit_value: 12000, restock: true, serials: [] }] }),
      ret({ status: 'void', sales_return_items: [{ id: 'y', return_id: 'r2', line_no: 1, product_name: 'Cam', quantity: 1, unit_value: 12000, restock: true, serials: [] }] })];
    expect(returnLines([line(1, 'Cam', 2, 12500)], inv, earlier)[0]).toMatchObject({ sold: 2, returned: 1, left: 1, unitCents: 1200000 });
  });

  test('credit comes first, then a refund of at most what was paid', () => {
    // Owes 14000. A 12000 return is all credit.
    expect(returnSplit({ valueCents: 1200000, inv, realPaidCents: 1000000, earlier: [] })).toEqual({ valueCents: 1200000, creditCents: 1200000, refundableCents: 0 });
    // Owes 2000 after that. The next 12000: 2000 credit, 10000 can be paid back.
    const after = { ...inv, paid_amount: 22000 };
    expect(returnSplit({ valueCents: 1200000, inv: after, realPaidCents: 1000000, earlier: [ret({ value_amount: 12000, credit_amount: 12000 })] }))
      .toEqual({ valueCents: 1200000, creditCents: 200000, refundableCents: 1000000 });
    // Never more back than the invoice was worth.
    expect(returnSplit({ valueCents: 5000000, inv: { total_amount: 24000, paid_amount: 24000 }, realPaidCents: 2400000, earlier: [ret({ value_amount: 20000, refund_amount: 20000 })] }))
      .toEqual({ valueCents: 400000, creditCents: 0, refundableCents: 400000 });
  });

  test('money received leaves out return credit and takes off refunds', () => {
    const pay = (id: string, amount: number, payment_method: 'cash' | 'return_credit') => ({ id, amount, payment_method, paid_on: '2026-12-02', status: 'active' as const, invoice_id: 'i',
      invoices: { invoice_number: 'INV-1', customer_id: 'c', customers: { customer_name: 'Saman' } } });
    const s = summarizeIncome([pay('p1', 10000, 'cash'), pay('p2', 12000, 'return_credit')], { from: '2026-12-01', to: '2026-12-31' }, [],
      [{ id: 'r1', return_number: 'RET-0002', invoice_id: 'i', customer_id: 'c', return_date: '2026-12-03', refund_amount: 2500, refund_method: 'cash', status: 'done', customers: { customer_name: 'Saman' } },
       { id: 'r2', return_number: 'RET-0003', invoice_id: 'i', return_date: '2026-12-03', refund_amount: 900, refund_method: 'cash', status: 'void' }]);
    expect(s.totalCents).toBe(750000);
    expect(s.entries.map((e) => e.cents)).toEqual([-250000, 1000000]);
    expect(s.byMethod).toEqual([{ method: 'cash', cents: 750000 }]);
  });

  test('a faulty unit cannot be sold by its S/N', () => {
    const u = { product_id: 'p', product_name: 'Cam', state: 'faulty' as const, invoice_id: null, order_id: null, invoice_number: null, channel: null, order_number: null, customer_name: null };
    expect(pickSaleUnit([u], null)).toEqual({ problem: 'Marked faulty. It cannot be sold.' });
  });
});

describe('claims', () => {
  const claim = (over: Partial<WarrantyClaim> = {}): WarrantyClaim => ({ id: 'c', business_id: 'b', claim_number: 'CLM-0001', serial_id: 's', serial_text: 'SN3', product_id: 'p', product_name: 'Hik Camera',
    customer_id: null, customer_name: 'Saman', customer_phone: '0771234567', invoice_id: null, order_id: null, problem: 'No picture', received_on: '2026-12-01', warranty_until: '2027-06-01',
    in_warranty: true, status: 'received', outcome: null, shop_id: null, sent_on: null, back_on: null, closed_on: null, replacement_serial_id: null, replaced_from_stock: false,
    charge: null, created_at: '', ...over });

  test('filters, search and days open', () => {
    expect(matchesFilter(claim(), 'open')).toBe(true);
    expect(matchesFilter(claim({ status: 'closed' }), 'open')).toBe(false);
    expect(matchesFilter(claim({ status: 'ready' }), 'ready')).toBe(true);
    expect(claimSearch(claim(), 'sn3')).toBe(true);
    expect(claimSearch(claim(), 'nimal')).toBe(false);
    expect(claimDays(claim(), '2026-12-15')).toBe(14);
    expect(claimDays(claim({ closed_on: '2026-12-05' }), '2026-12-15')).toBe(4);
  });

  test('the message tells the customer where the claim is', () => {
    expect(claimMessage(claim(), 'SecU')).toContain('CLM-0001 for Hik Camera (S/N SN3)');
    expect(claimMessage(claim({ status: 'ready', outcome: 'replaced', charge: 1500 }), 'SecU', 'SN3-NEW', (n) => `LKR ${n}`))
      .toContain('replaced with a new unit (S/N SN3-NEW). Charge: LKR 1500. You can collect it');
  });
});
