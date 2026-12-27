import { calcQuotation, formatMoney, lineCents, parseMoney, parseMoneyOrZero, parseQty, toCents } from '../src/lib/money';
import { planFifo, validateManual } from '../src/lib/allocation';
import { addDaysISO, isValidISODate, localDateOf } from '../src/lib/dates';
import { newItem, nextPurchaseNumber, parseItems, withUsualPrice } from '../src/lib/items';

describe('money', () => {
  test('parseMoney accepts valid amounts and commas', () => {
    expect(parseMoney('12,500.50')).toBe(12500.5);
    expect(parseMoney('100')).toBe(100);
  });
  test('parseMoney rejects invalid, zero, negative and 3-decimals', () => {
    for (const bad of ['', 'abc', '0', '-5', '1.234', '1e3', '12.']) expect(parseMoney(bad)).toBeNull();
  });
  test('parseMoneyOrZero allows empty and zero', () => {
    expect(parseMoneyOrZero('')).toBe(0);
    expect(parseMoneyOrZero('0')).toBe(0);
    expect(parseMoneyOrZero('x')).toBeNull();
  });
  test('parseQty allows up to 3 decimals', () => {
    expect(parseQty('2.5')).toBe(2.5);
    expect(parseQty('0.001')).toBe(0.001);
    expect(parseQty('0')).toBeNull();
    expect(parseQty('1.2345')).toBeNull();
  });
  test('floating point sums stay exact in cents', () => {
    expect(toCents(0.1) + toCents(0.2)).toBe(toCents(0.3));
  });
  test('formatMoney', () => expect(formatMoney(85000)).toBe('LKR 85,000.00'));
});

describe('line amounts match PostgreSQL round(quantity * unit_price, 2)', () => {
  test('half-cent rounds up like the database (1.5 x 0.15 = 0.225 -> 0.23)', () => {
    // Plain floating point gives 0.22499999... and would round down to 0.22.
    expect(lineCents(1.5, 0.15)).toBe(23);
  });
  test('whole numbers and 3-decimal quantities', () => {
    expect(lineCents(2, 30000)).toBe(6000000);
    expect(lineCents(0.001, 0.01)).toBe(0);
    expect(lineCents(1.234, 10)).toBe(1234);
  });
  test('quotation totals use the same rounding', () => {
    expect(calcQuotation([{ quantity: 1.5, unitPrice: 0.15, discount: 0 }], 0).subtotal).toBe(0.23);
  });
});

describe('parseItems (purchase and quotation product rows)', () => {
  const row = (name: string, qty: string, price: string, discount = '') => ({ ...newItem(), name, qty, price, discount });
  test('two valid products give the subtotal', () => {
    const r = parseItems([row('Rice 5kg', '2', '1500'), row('Sugar', '3', '250.50')]);
    expect(r.errors).toEqual({});
    expect(r.items).toHaveLength(2);
    expect(r.subtotal).toBe(3751.5);
  });
  test('line discount is subtracted and cannot exceed the line amount', () => {
    expect(parseItems([row('A', '2', '100', '50')]).subtotal).toBe(150);
    const bad = row('A', '1', '100', '100.01');
    expect(parseItems([bad]).errors[bad.key]).toMatch(/cannot exceed/);
  });
  test('discount equal to a half-cent line amount is allowed (database allows it too)', () => {
    expect(parseItems([row('A', '1.5', '0.15', '0.23')]).errors).toEqual({});
  });
  test('any invalid row returns no items', () => {
    const bad = row('', '1', '10');
    const r = parseItems([row('A', '1', '10'), bad]);
    expect(r.items).toEqual([]);
    expect(r.errors[bad.key]).toMatch(/product name/);
  });
  test('empty list is an error', () => expect(parseItems([]).errors._).toMatch(/at least one/));
});

describe('quotation totals (matches assignment example)', () => {
  test('subtotal 87,500, discount 2,500, total 85,000', () => {
    const t = calcQuotation(
      [
        { quantity: 5, unitPrice: 3000, discount: 0 },
        { quantity: 5, unitPrice: 1500, discount: 0 },
        { quantity: 2, unitPrice: 30000, discount: 0 },
        { quantity: 5, unitPrice: 1000, discount: 0 },
      ],
      2500,
    );
    expect(t.subtotal).toBe(87500);
    expect(t.total).toBe(85000);
  });
  test('line-level discount and decimal quantity', () => {
    const t = calcQuotation([{ quantity: 1.5, unitPrice: 100.1, discount: 10 }], 0);
    expect(t.lineTotals[0]).toBe(140.15);
  });
});

describe('FIFO allocation', () => {
  const inv = [
    { id: 'b', purchaseDate: '2026-12-06', createdAt: '2026-12-06T10:00:00Z', outstanding: 5000 },
    { id: 'a', purchaseDate: '2026-12-01', createdAt: '2026-12-01T10:00:00Z', outstanding: 10000 },
    { id: 'c', purchaseDate: '2026-12-10', createdAt: '2026-12-10T10:00:00Z', outstanding: 3000 },
  ];
  test('settles oldest first and partially settles the next', () => {
    const r = planFifo(inv, 12000);
    expect(r.allocations).toEqual([{ purchaseId: 'a', amount: 10000 }, { purchaseId: 'b', amount: 2000 }]);
    expect(r.unallocated).toBe(0);
  });
  test('overpayment leaves unallocated credit', () => {
    const r = planFifo(inv, 20000);
    expect(r.allocations.reduce((s, a) => s + a.amount, 0)).toBe(18000);
    expect(r.unallocated).toBe(2000);
  });
  test('same date uses creation time as tie-breaker', () => {
    const r = planFifo(
      [
        { id: 'late', purchaseDate: '2026-12-01', createdAt: '2026-12-01T12:00:00Z', outstanding: 100 },
        { id: 'early', purchaseDate: '2026-12-01', createdAt: '2026-12-01T09:00:00Z', outstanding: 100 },
      ],
      100,
    );
    expect(r.allocations[0].purchaseId).toBe('early');
  });
  test('ignores fully paid invoices', () => {
    const r = planFifo([{ id: 'x', purchaseDate: '2026-12-01', createdAt: '', outstanding: 0 }], 50);
    expect(r.allocations).toEqual([]);
    expect(r.unallocated).toBe(50);
  });
  test('cent-level precision', () => {
    const r = planFifo([{ id: 'x', purchaseDate: '2026-12-01', createdAt: '', outstanding: 0.3 }], 0.1);
    expect(r.allocations[0].amount).toBe(0.1);
    expect(r.unallocated).toBe(0);
  });
});

describe('manual allocation validation', () => {
  const inv = [{ id: 'a', purchaseDate: '2026-12-01', createdAt: '', outstanding: 1000 }];
  test('valid', () => expect(validateManual(inv, [{ purchaseId: 'a', amount: 400 }], 500)).toBeNull());
  test('exceeds invoice outstanding', () => expect(validateManual(inv, [{ purchaseId: 'a', amount: 1200 }], 5000)).toMatch(/outstanding/));
  test('exceeds payment amount', () => expect(validateManual(inv, [{ purchaseId: 'a', amount: 600 }], 500)).toMatch(/payment amount/));
  test('unknown invoice', () => expect(validateManual(inv, [{ purchaseId: 'z', amount: 1 }], 500)).toMatch(/does not belong/));
  test('duplicate invoice', () =>
    expect(validateManual(inv, [{ purchaseId: 'a', amount: 1 }, { purchaseId: 'a', amount: 1 }], 500)).toMatch(/twice/));
  test('zero amount', () => expect(validateManual(inv, [{ purchaseId: 'a', amount: 0 }], 500)).toMatch(/positive/));
});

describe('dates', () => {
  test('valid / invalid ISO dates', () => {
    expect(isValidISODate('2026-12-27')).toBe(true);
    expect(isValidISODate('2026-02-30')).toBe(false);
    expect(isValidISODate('27-12-2026')).toBe(false);
  });
  test('addDays crosses month boundary', () => expect(addDaysISO('2026-12-30', 3)).toBe('2027-01-02'));
  test('localDateOf uses the phone time zone, not UTC', () => {
    // 00:10 local time on 1 Dec. In Sri Lanka this is 30 Nov 18:40 in UTC.
    const justAfterMidnight = new Date(2026, 11, 1, 0, 10).toISOString();
    expect(localDateOf(justAfterMidnight)).toBe('2026-12-01');
  });
});

describe('withUsualPrice (lower price shown as a discount)', () => {
  const row = (quantity: number, unit_price: number, discount_amount = 0) => ({ product_name: 'Camera', quantity, unit_price, discount_amount });
  const total = (i: { quantity: number; unit_price: number; discount_amount: number }) => lineCents(i.quantity, i.unit_price) - toCents(i.discount_amount);
  test('lower price: usual unit price plus a discount, same total', () => {
    const r = withUsualPrice(row(2, 1500), 1750);
    expect(r).toMatchObject({ unit_price: 1750, discount_amount: 500 });
    expect(total(r)).toBe(total(row(2, 1500)));
  });
  test('adds to a line discount already typed, and keeps cents exact', () => {
    const r = withUsualPrice(row(1.5, 0.15, 0.01), 0.2);
    expect(total(r)).toBe(total(row(1.5, 0.15, 0.01)));
    expect(r.discount_amount).toBeCloseTo(0.08, 10); // 0.30 - 0.23 (1.5 x 0.15 rounds up) + 0.01
  });
  test('higher, equal or no usual price: kept as typed', () => {
    for (const usual of [1000, 1500, null, undefined, 0]) expect(withUsualPrice(row(2, 1500), usual)).toEqual(row(2, 1500));
  });
});

describe('nextPurchaseNumber', () => {
  test('starts at PUR-0001', () => expect(nextPurchaseNumber([])).toBe('PUR-0001'));
  test('one more than the highest, other styles ignored', () => {
    expect(nextPurchaseNumber(['PUR-0001', 'pur-0009', 'PUR-0003', 'INV-0050', 'INV-2026-001', 'SUP-77', '0001', 'PUR-12A'])).toBe('PUR-0010');
  });
  test('keeps going past 9999', () => expect(nextPurchaseNumber(['PUR-9999'])).toBe('PUR-10000'));
});
