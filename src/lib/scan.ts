// Barcodes, serial numbers and warranty. No React Native imports, so it is easy to test.
import { daysBetween, formatDate } from './dates';
import { ItemDraft, newItem } from './items';
import { priceFor, priceInput, ProductKind } from './products';
import type { Product, SerialDetail } from './types';

/** Scanners sometimes add spaces or a line end. */
export const cleanCode = (raw: string) => raw.replace(/[\r\n\t]/g, '').trim();

/** All barcodes of a product: the main one first, then the others. */
export const barcodesOf = (p: Pick<Product, 'barcode' | 'alt_barcodes'>) => [...(p.barcode ? [p.barcode] : []), ...(p.alt_barcodes ?? [])];

/** The product with this barcode, as its main or another barcode. */
export function productByBarcode(products: Product[], code: string, except?: string): Product | undefined {
  const c = cleanCode(code);
  return c ? products.find((p) => p.id !== except && (p.barcode === c || !!p.alt_barcodes?.includes(c))) : undefined;
}

/**
 * Warranty works per unit, by its own S/N. When a code scanned there is a product barcode instead
 * (the same on every box), this says so and what to do. Undefined when the code is not a product barcode.
 */
export function barcodeNotSerial(products: Product[], code: string): { message: string; detail: string } | undefined {
  const p = productByBarcode(products, code);
  if (!p) return undefined;
  const message = `${cleanCode(code)} is the product barcode of ${p.product_name}, not a unit serial number`;
  return {
    message,
    detail: p.track_serials
      ? 'Scan the S/N label on the unit itself. Each unit has its own S/N, and it is saved when you scan it on a purchase, invoice or order.'
      : `"Track serial numbers" is off for ${p.product_name}, so no unit S/N was saved. Turn it on in the product, then scan each unit's S/N on the purchase or invoice. If this code is different on every unit, it is a serial number: remove it from the product's barcodes.`,
  };
}

/** The row that already has this serial (letter case ignored). */
export const rowWithSerial = (items: ItemDraft[], serial: string) =>
  items.find((i) => (i.serials ?? []).some((s) => s.toUpperCase() === cleanCode(serial).toUpperCase()));

/**
 * A sale scanned by its S/N alone: the product goes on a row with the serial.
 * A row of that product that still needs serials (its quantity is more than its serials) takes it without a new unit;
 * otherwise one more is added. Returns the rows and the row that changed.
 */
export function addSoldSerial(items: ItemDraft[], p: Product, serial: string, kind: ProductKind): { items: ItemDraft[]; key: string } {
  const name = p.product_name.trim().toLowerCase();
  const open = items.find((i) => i.name.trim().toLowerCase() === name && (i.serials?.length ?? 0) < (Number(i.qty) || 0));
  const base = open ? { items, key: open.key } : addScannedProduct(items, p, kind);
  return { key: base.key, items: base.items.map((i) => (i.key === base.key ? addSerial(i, serial) ?? i : i)) };
}

/**
 * Which unit a scanned S/N on a sale is. Units already sold (or on another draft) are not free.
 * docId is the invoice or order being edited: its own units are free.
 */
export function pickSaleUnit(units: Pick<SerialDetail, 'product_id' | 'product_name' | 'state' | 'invoice_id' | 'order_id' | 'invoice_number' | 'channel' | 'order_number' | 'customer_name'>[], docId: string | null):
  { unit: (typeof units)[number] } | { problem: string } | null {
  if (!units.length) return null;
  const own = (u: (typeof units)[number]) => !!docId && (u.invoice_id === docId || u.order_id === docId);
  const free = units.filter((u) => own(u) || u.state === 'in_stock' || u.state === 'unknown');
  if (free.length === 1) return { unit: free[0] };
  if (free.length > 1) return { problem: `This serial is on ${free.length} products. Scan the product barcode first, then its serial in the row.` };
  const u = units[0];
  if (u.state === 'faulty') return { problem: 'Marked faulty. It cannot be sold.' };
  const where = u.invoice_number ?? (u.order_number ? `${u.channel ?? ''} ${u.order_number}`.trim() : 'another sale');
  return { problem: `${u.state === 'reserved' ? 'Held on draft' : 'Already sold on'} ${where}${u.customer_name ? ` (${u.customer_name})` : ''}` };
}

/**
 * Adds a scanned product to the item rows: one more on its row if it is there already,
 * otherwise a new row (an empty first row is used). Returns the rows and the row that changed.
 */
export function addScannedProduct(items: ItemDraft[], p: Product, kind: ProductKind): { items: ItemDraft[]; key: string } {
  const same = items.find((i) => i.name.trim().toLowerCase() === p.product_name.trim().toLowerCase());
  if (same) {
    const qty = Number(same.qty) || 0;
    return { key: same.key, items: items.map((i) => (i === same ? { ...i, qty: String(Math.round((qty + 1) * 1000) / 1000) } : i)) };
  }
  const row: ItemDraft = { ...newItem(), name: p.product_name, price: priceInput(priceFor(p, kind)) };
  const blank = items.find((i) => !i.name.trim() && !i.price.trim());
  return { key: (blank ?? row).key, items: blank ? items.map((i) => (i === blank ? { ...row, key: i.key } : i)) : [...items, row] };
}

/** Adds a serial to a row. More serials than the quantity raises the quantity. Returns null when it is already there. */
export function addSerial(item: ItemDraft, raw: string): ItemDraft | null {
  const serial = cleanCode(raw);
  const list = item.serials ?? [];
  if (!serial || list.some((s) => s.toUpperCase() === serial.toUpperCase())) return null;
  const serials = [...list, serial];
  const qty = Number(item.qty) || 0;
  return { ...item, serials, qty: serials.length > qty ? String(serials.length) : item.qty };
}

export const removeSerial = (item: ItemDraft, serial: string): ItemDraft => ({ ...item, serials: (item.serials ?? []).filter((s) => s !== serial) });

/** Serial rows to send to the database: only rows with serials. */
export const serialPayload = (items: ItemDraft[]) =>
  items.filter((i) => i.name.trim() && i.serials?.length).map((i) => ({ product_name: i.name.trim(), serials: i.serials! }));

/** Barcodes scanned on rows whose product had none, to save onto the products. */
export const barcodePayload = (items: ItemDraft[]) =>
  items.filter((i) => i.name.trim() && i.barcode).map((i) => ({ product_name: i.name.trim(), barcode: i.barcode! }));

/** "2 of 3 serials scanned". Null when the counts match or the row has none and does not need them. */
export function serialGap(item: ItemDraft, needed: boolean): string | null {
  const have = item.serials?.length ?? 0;
  const qty = Number(item.qty);
  if (!needed && !have) return null;
  if (!Number.isFinite(qty) || qty <= 0 || have === qty) return null;
  return `${have} of ${qty} serial${qty === 1 ? '' : 's'} scanned`;
}

export type WarrantyState = 'none' | 'active' | 'ending' | 'expired';

/** Warranty on a day: active, ending (within 30 days), expired, or none (no warranty set, or not sold). */
export function warrantyState(until: string | null, today: string): { state: WarrantyState; daysLeft: number | null } {
  if (!until) return { state: 'none', daysLeft: null };
  const left = daysBetween(today, until);
  return { state: left < 0 ? 'expired' : left <= 30 ? 'ending' : 'active', daysLeft: left };
}

/** "8 months left", "12 days left", "Ended 3 days ago". */
export function warrantyText(until: string | null, today: string): string {
  const { state, daysLeft } = warrantyState(until, today);
  if (state === 'none' || daysLeft === null) return 'No warranty';
  if (state === 'expired') return `Ended ${-daysLeft} day${daysLeft === -1 ? '' : 's'} ago`;
  if (daysLeft >= 60) return `${Math.floor(daysLeft / 30.44)} months left`;
  return daysLeft === 0 ? 'Ends today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
}

/** "S/N: A, B · Warranty 24 months, until 10 Jan 2028" for each product on a document (key: product name in lower case). */
export function serialNotes(units: Pick<SerialDetail, 'product_name' | 'serial' | 'warranty' | 'warranty_until'>[]): Map<string, string> {
  const groups = new Map<string, typeof units>();
  for (const u of units) {
    const k = u.product_name.trim().toLowerCase();
    groups.set(k, [...(groups.get(k) ?? []), u]);
  }
  const notes = new Map<string, string>();
  for (const [k, list] of groups) {
    const first = list[0];
    const w = first.warranty ? ` · Warranty ${first.warranty} months${first.warranty_until ? `, until ${formatDate(first.warranty_until)}` : ''}` : '';
    notes.set(k, `S/N: ${list.map((u) => u.serial).join(', ')}${w}`);
  }
  return notes;
}
