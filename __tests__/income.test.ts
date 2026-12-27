import { periodRange, ReceivedPayment, summarizeIncome } from '../src/lib/income';

const pay = (id: string, amount: number, paid_on: string, extra: Partial<ReceivedPayment> = {}): ReceivedPayment => ({
  id, amount, paid_on, payment_method: 'cash', status: 'active', invoice_id: 'i' + id,
  invoices: { invoice_number: 'INV-' + id, customer_id: 'c1', customers: { customer_name: 'Kamal' } }, ...extra,
});

describe('periodRange', () => {
  test('week starts on Monday', () => {
    expect(periodRange('week', '2026-12-15')).toEqual({ from: '2026-12-14', to: '2026-12-15' }); // a Tuesday
    expect(periodRange('week', '2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' }); // a Sunday
  });
  test('months and years', () => {
    expect(periodRange('month', '2026-12-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(periodRange('last_month', '2026-03-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('last_month', '2026-01-05')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodRange('year', '2026-12-15')).toEqual({ from: '2026-01-01', to: '2026-12-15' });
    expect(periodRange('today', '2026-12-15')).toEqual({ from: '2026-12-15', to: '2026-12-15' });
  });
});

describe('summarizeIncome', () => {
  const list = [
    pay('1', 0.1, '2026-12-01'),
    pay('2', 0.2, '2026-12-03', { payment_method: 'bank_transfer', invoices: { invoice_number: 'INV-2', customer_id: 'c2', customers: { customer_name: 'Nimal' } } }),
    pay('3', 1000, '2026-12-03', { status: 'reversed' }),
    pay('4', 5, '2026-11-30'),
  ];
  const s = summarizeIncome(list, { from: '2026-12-01', to: '2026-12-03' });
  test('adds only active payments inside the dates, in cents', () => {
    expect(s.totalCents).toBe(30);
    expect(s.count).toBe(2);
    expect(s.entries.map((p) => p.id)).toEqual(['2', '1']);
  });
  test('groups by method and customer, largest first', () => {
    expect(s.byMethod).toEqual([{ method: 'bank_transfer', cents: 20 }, { method: 'cash', cents: 10 }]);
    expect(s.byCustomer).toEqual([{ id: 'c2', name: 'Nimal', cents: 20 }, { id: 'c1', name: 'Kamal', cents: 10 }]);
  });
  test('one bar for every day, including days with nothing', () => {
    expect(s.series).toEqual([{ key: '2026-12-01', label: '1', cents: 10 }, { key: '2026-12-02', label: '2', cents: 0 }, { key: '2026-12-03', label: '3', cents: 20 }]);
  });
  test('paid orders are added, unpaid ones are not', () => {
    const o = (id: string, payout_on: string | null, payment_type: 'platform' | 'cod' | 'prepaid') => ({ id, channel: 'Daraz', order_number: id, payment_type, customer_name: null, payout_amount: 1, payout_on });
    const t = summarizeIncome(list, { from: '2026-12-01', to: '2026-12-03' }, [o('a', '2026-12-02', 'cod'), o('b', null, 'platform'), o('c', '2026-12-09', 'prepaid')]);
    expect(t.totalCents).toBe(130);
    expect(t.bySource).toEqual([{ source: 'cod', cents: 100 }, { source: 'invoice', cents: 30 }]);
    expect(t.entries.map((e) => [e.id, e.title, e.method])).toEqual([['2', 'Nimal', 'bank_transfer'], ['a', 'Daraz order', null], ['1', 'Kamal', 'cash']]);
    expect(t.byMethod.reduce((n, m) => n + m.cents, 0)).toBe(30);
  });
  test('a long range gets one bar per month, across the new year', () => {
    const y = summarizeIncome(list, { from: '2026-11-01', to: '2027-01-31' });
    expect(y.series.map((b) => [b.label, b.cents])).toEqual([['Nov', 500], ['Dec', 30], ['Jan', 0]]);
  });
});
