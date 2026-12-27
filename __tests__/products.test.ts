import { matchesProduct, priceFor, priceInput, productSchema, suggestProducts } from '../src/lib/products';
import { revealDelta } from '../src/lib/reveal';
import type { Product } from '../src/lib/types';

const p = (product_name: string, extra: Partial<Product> = {}): Product =>
  ({ id: product_name, business_id: 'b', product_name, unit: null, cost_price: null, selling_price: null, is_active: true, created_at: '', ...extra });
const names = (list: Product[], q: string) => suggestProducts(list, q).map((x) => x.product_name);

describe('suggestProducts', () => {
  const list = [p('Brown Rice'), p('Licorice'), p('rice 5kg'), p('Rice 10kg'), p('Dhal'), p('Rice old', { is_active: false })];
  test('starts with, then word start, then contains; inactive products are left out', () => {
    expect(names(list, ' RICE ')).toEqual(['Rice 10kg', 'rice 5kg', 'Brown Rice', 'Licorice']);
  });
  test('words may be typed in any order', () => expect(names(list, '5kg ri')).toEqual(['rice 5kg']));
  test('nothing typed or a brand-new name gives no suggestions', () => {
    expect(names(list, '  ')).toEqual([]);
    expect(names(list, 'Soap')).toEqual([]);
  });
  test('at most 5, and the catalog is not reordered', () => {
    const many = ['F', 'E', 'D', 'C', 'B', 'A'].map((n) => p(`Pen ${n}`));
    expect(names(many, 'pen')).toEqual(['Pen A', 'Pen B', 'Pen C', 'Pen D', 'Pen E']);
    expect(many[0].product_name).toBe('Pen F');
  });
  test('Sinhala names work, and an empty search matches everything', () => {
    expect(names([p('සහල් කිලෝ 5')], 'සහල්')).toHaveLength(1);
    expect(matchesProduct('Dhal', '')).toBe(true);
  });
});

describe('prices', () => {
  const rice = p('Rice', { cost_price: 1500, selling_price: 1750.5 });
  test('purchases use cost, quotations use selling', () => {
    expect(priceFor(rice, 'purchase')).toBe(1500);
    expect(priceFor(rice, 'quotation')).toBe(1750.5);
    expect(priceFor(p('New'), 'quotation')).toBeNull();
  });
  test('text for the price box', () => expect([1500, 1750.5, null].map(priceInput)).toEqual(['1500', '1750.50', '']));
});

describe('productSchema', () => {
  const form = { product_name: ' Rice ', unit: '', cost_price: '', selling_price: '1,750.50' };
  test('trims, and empty values become null', () => {
    expect(productSchema.parse(form)).toEqual({ product_name: 'Rice', unit: null, cost_price: null, selling_price: 1750.5 });
  });
  test.each([{ product_name: '  ' }, { cost_price: '0' }, { cost_price: '-1' }, { selling_price: '1.234' }, { selling_price: 'abc' }, { cost_price: '10000000000' }])('rejects %p', (bad) => {
    expect(productSchema.safeParse({ ...form, ...bad }).success).toBe(false);
  });
});

describe('revealDelta', () => {
  test('no scroll when the block is already visible', () => expect(revealDelta(100, 300, 60, 500)).toBe(0));
  test('scrolls only as much as needed', () => expect(revealDelta(300, 600, 60, 500)).toBe(108));
  test('never hides the top of the block', () => expect(revealDelta(100, 900, 60, 500)).toBe(32));
});
