import { newItem } from '../src/lib/items';
import { addScannedProduct, addSerial, addSoldSerial, barcodeNotSerial, barcodePayload, cleanCode, pickSaleUnit, productByBarcode, removeSerial, rowWithSerial, serialGap, serialPayload, warrantyState, warrantyText } from '../src/lib/scan';
import type { Product } from '../src/lib/types';
import { boxSize, cropRect } from '../src/lib/scanArea';

const p = (name: string, extra: Partial<Product> = {}): Product =>
  ({ id: name, business_id: 'b', product_name: name, unit: null, cost_price: 900, selling_price: 1200, is_active: true, created_at: '', barcode: null, ...extra });
const cam = p('Hik Camera', { barcode: '6901234567890' });

test('codes are cleaned and found', () => {
  expect(cleanCode(' 6901234567890\r\n')).toBe('6901234567890');
  expect(productByBarcode([p('A'), cam], '6901234567890 ')).toBe(cam);
  expect(productByBarcode([p('A')], '')).toBeUndefined();
});

describe('addScannedProduct', () => {
  test('uses the empty first row, with the price for the form', () => {
    const r = addScannedProduct([newItem()], cam, 'purchase');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ name: 'Hik Camera', price: '900', qty: '1' });
    expect(r.key).toBe(r.items[0].key);
  });
  test('the same product again adds one to its row', () => {
    const one = addScannedProduct([newItem()], cam, 'quotation').items;
    const two = addScannedProduct(one, cam, 'quotation');
    expect(two.items).toHaveLength(1);
    expect(two.items[0]).toMatchObject({ qty: '2', price: '1200' });
  });
  test('another product gets a new row', () => {
    const one = addScannedProduct([newItem()], cam, 'quotation').items;
    expect(addScannedProduct(one, p('Cable'), 'quotation').items.map((i) => i.name)).toEqual(['Hik Camera', 'Cable']);
  });
});

describe('serials', () => {
  const row = { ...newItem(), name: 'Hik Camera', qty: '2' };
  test('adding raises the quantity only when needed, and refuses the same serial twice', () => {
    const a = addSerial(row, 'SN1')!;
    expect(a).toMatchObject({ serials: ['SN1'], qty: '2' });
    const b = addSerial(addSerial(a, 'SN2')!, 'SN3')!;
    expect(b).toMatchObject({ serials: ['SN1', 'SN2', 'SN3'], qty: '3' });
    expect(addSerial(b, 'sn2')).toBeNull();
    expect(addSerial(b, '  ')).toBeNull();
    expect(removeSerial(b, 'SN2').serials).toEqual(['SN1', 'SN3']);
  });
  test('gap message', () => {
    expect(serialGap({ ...row, serials: ['A'] }, true)).toBe('1 of 2 serials scanned');
    expect(serialGap({ ...row, serials: ['A', 'B'] }, true)).toBeNull();
    expect(serialGap(row, false)).toBeNull();
    expect(serialGap(row, true)).toBe('0 of 2 serials scanned');
  });
  test('payloads keep only rows with something to save', () => {
    const items = [{ ...row, serials: ['A'] }, { ...row, name: 'Cable', barcode: '480' }, { ...newItem(), serials: ['X'] }];
    expect(serialPayload(items)).toEqual([{ product_name: 'Hik Camera', serials: ['A'] }]);
    expect(barcodePayload(items)).toEqual([{ product_name: 'Cable', barcode: '480' }]);
  });
});

describe('warranty', () => {
  const today = '2026-12-15';
  test('states', () => {
    expect(warrantyState(null, today).state).toBe('none');
    expect(warrantyState('2027-12-15', today).state).toBe('active');
    expect(warrantyState('2027-01-10', today).state).toBe('ending');
    expect(warrantyState('2026-12-14', today).state).toBe('expired');
  });
  test('text', () => {
    expect(warrantyText('2027-12-15', today)).toBe('11 months left');
    expect(warrantyText('2027-01-10', today)).toBe('26 days left');
    expect(warrantyText('2026-12-15', today)).toBe('Ends today');
    expect(warrantyText('2026-12-12', today)).toBe('Ended 3 days ago');
    expect(warrantyText(null, today)).toBe('No warranty');
  });
});

test('other barcodes find the product too, and a product can be left out', () => {
  const dvr = p('DVR', { barcode: '111', alt_barcodes: ['MAT-555', '222'] });
  expect(productByBarcode([cam, dvr], 'MAT-555')).toBe(dvr);
  expect(productByBarcode([cam, dvr], '222', 'DVR')).toBeUndefined();
});

describe('selling by the S/N alone', () => {
  const unit = (over: Record<string, unknown> = {}) => ({ product_id: 'Hik Camera', product_name: 'Hik Camera', state: 'in_stock', invoice_id: null, order_id: null,
    invoice_number: null, channel: null, order_number: null, customer_name: null, ...over }) as Parameters<typeof pickSaleUnit>[0][number];

  test('a unit in stock is picked; a sold one says where', () => {
    expect(pickSaleUnit([], null)).toBeNull();
    expect(pickSaleUnit([unit()], null)).toEqual({ unit: unit() });
    expect(pickSaleUnit([unit({ state: 'sold', invoice_id: 'i1', invoice_number: 'INV-1', customer_name: 'Saman' })], null)).toEqual({ problem: 'Already sold on INV-1 (Saman)' });
    expect(pickSaleUnit([unit({ state: 'reserved', invoice_id: 'i1', invoice_number: 'INV-2' })], null)).toEqual({ problem: 'Held on draft INV-2' });
    expect(pickSaleUnit([unit({ state: 'reserved', invoice_id: 'i1', invoice_number: 'INV-2' })], 'i1')).toHaveProperty('unit');
    expect(pickSaleUnit([unit(), unit({ product_id: 'x' })], null)).toHaveProperty('problem');
  });

  test('a row still waiting for serials takes it; otherwise one more is added', () => {
    let r = addSoldSerial([newItem()], cam, 'SN1', 'quotation');
    expect(r.items[0]).toMatchObject({ name: 'Hik Camera', qty: '1', serials: ['SN1'] });
    r = addSoldSerial(r.items, cam, 'SN2', 'quotation');
    expect(r.items[0]).toMatchObject({ qty: '2', serials: ['SN1', 'SN2'] });
    const waiting = [{ ...newItem(), name: 'Hik Camera', qty: '3', price: '1200', serials: ['SN1'] }];
    expect(addSoldSerial(waiting, cam, 'SN2', 'quotation').items[0]).toMatchObject({ qty: '3', serials: ['SN1', 'SN2'] });
    expect(rowWithSerial(waiting, ' sn1 ')).toBe(waiting[0]);
  });
});

describe('barcodeNotSerial', () => {
  const base = { business_id: 'b1', unit: null, cost_price: 1, selling_price: 2, is_active: true, created_at: '' };
  const products = [
    { ...base, id: 'a', product_name: 'EZVIZ C6N', barcode: 'BH6390116', alt_barcodes: [], track_serials: false },
    { ...base, id: 'b', product_name: 'Hik Camera', barcode: '690123', alt_barcodes: ['HIK-ALT'], track_serials: true },
  ] as unknown as Parameters<typeof barcodeNotSerial>[0];
  it('explains a product barcode when serials are off', () => {
    const r = barcodeNotSerial(products, ' BH6390116 \n');
    expect(r?.message).toBe('BH6390116 is the product barcode of EZVIZ C6N, not a unit serial number');
    expect(r?.detail).toMatch(/Track serial numbers" is off/);
  });
  it('asks for the unit S/N when serials are on, also for another barcode', () => {
    expect(barcodeNotSerial(products, 'HIK-ALT')?.detail).toMatch(/S\/N label on the unit/);
  });
  it('is undefined for a code that is not a product barcode', () => {
    expect(barcodeNotSerial(products, 'SN-1')).toBeUndefined();
  });
});

describe('cropRect', () => {
  it('maps the middle band of a portrait view onto a landscape frame', () => {
    // 1920x1080 frame shown in a 390x600 view: cover scale = 600/1080, visible width = 702 px of the frame.
    const r = cropRect(1920, 1080, 390, 600);
    expect(r.w).toBe(702);
    expect(r.x).toBe(609);
    const boxH = boxSize(390).h; // 167.7 px on screen
    expect(r.h).toBe(Math.round((boxH * 1.6) / (600 / 1080)));
    expect(Math.abs(r.y + r.h / 2 - 540)).toBeLessThanOrEqual(1);
  });
  it('never asks for more than the frame', () => {
    const r = cropRect(640, 480, 1000, 200);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(640);
    expect(r.y + r.h).toBeLessThanOrEqual(480);
  });
  it('reads the whole frame before the sizes are known', () => {
    expect(cropRect(1280, 720, 0, 0)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
  });
});
