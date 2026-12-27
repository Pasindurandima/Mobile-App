import { formatQty, ORDER_NEXT, ProductStock, shortage, stockByName, stockState, stockValueCents, waitingPayout, OnlineOrder, inventoryError } from '../src/lib/inventory';

const p = (extra: Partial<ProductStock> = {}): ProductStock => ({
  product_id: 'p', business_id: 'b', product_name: 'CCTV Camera', unit: null, cost_price: 8000, selling_price: 12000, is_active: true,
  reorder_level: null, bought: 10, sold: 3, sent_online: 1, adjusted: 0, in_stock: 6, ...extra,
});

describe('stockState', () => {
  test('nothing ever recorded is not tracked', () => expect(stockState(p({ bought: 0, sold: 0, sent_online: 0, in_stock: 0 }))).toBe('none'));
  test('zero or below is out of stock', () => {
    expect(stockState(p({ in_stock: 0 }))).toBe('out');
    expect(stockState(p({ in_stock: -2 }))).toBe('out');
  });
  test('at or under the low stock level is low', () => {
    expect(stockState(p({ reorder_level: 6 }))).toBe('low');
    expect(stockState(p({ reorder_level: 5 }))).toBe('ok');
    expect(stockState(p())).toBe('ok');
  });
});

test('stock value counts only items on the shelf with a cost price', () => {
  expect(stockValueCents([p({ in_stock: 1.5, cost_price: 0.33 }), p({ in_stock: -3 }), p({ cost_price: null })])).toBe(50);
});

test('formatQty', () => {
  expect([formatQty(12), formatQty(1.5, 'kg'), formatQty(1234.5678)]).toEqual(['12', '1.5 kg', '1,234.568']);
});

test('shortage warns only when asking for more than there is', () => {
  const map = stockByName([p(), p({ product_name: 'Cable', in_stock: 0 }), p({ product_name: 'Service', bought: 0, sold: 0, sent_online: 0, in_stock: 0 })]);
  expect(shortage(map, ' cctv camera ', 6)).toBeNull();
  expect(shortage(map, 'CCTV Camera', 7)).toBe('Only 6 in stock');
  expect(shortage(map, 'cable', 1)).toBe('Out of stock');
  expect(shortage(map, 'Service', 5)).toBeNull();
  expect(shortage(map, 'Unknown', 5)).toBeNull();
});

test('waitingPayout uses the expected payout, and skips paid, returned and cancelled orders', () => {
  const o = (extra: Partial<OnlineOrder>): OnlineOrder => ({ id: 'o', business_id: 'b', channel: 'Daraz', order_number: '1', order_date: '2026-12-01', customer_name: null, customer_phone: null, delivery_address: null, courier: null, tracking_number: null, delivery_charge: 0, payment_type: 'platform', status: 'shipped', total_amount: 100, payout_amount: null, payout_on: null, notes: null, created_at: '', ...extra });
  expect(waitingPayout([o({}), o({ payout_amount: 90 }), o({ payout_on: '2026-12-02', payout_amount: 80 }), o({ status: 'returned' }), o({ status: 'cancelled' })])).toEqual({ cents: 19000, count: 2 });
});

test('order steps end at returned and cancelled', () => {
  expect(ORDER_NEXT.returned).toEqual([]);
  expect(ORDER_NEXT.pending).toContain('cancelled');
});

test('errors are explained', () => {
  expect(inventoryError("Could not find the table 'public.product_stock' in the schema cache")).toContain('009_inventory.sql');
  expect(inventoryError('duplicate key value violates unique constraint "online_orders_number_unique"')).toBe('This order number is already saved.');
  expect(inventoryError('Other')).toBe('Other');
});
