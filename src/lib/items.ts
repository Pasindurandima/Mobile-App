import { lineCents, parseMoney, parseMoneyOrZero, parseQty, toCents, fromCents } from './money';

export interface ItemDraft {
  key: string; name: string; qty: string; price: string; discount: string;
  /** Serial numbers scanned for this row (products that track serials). */
  serials?: string[];
  /** Barcode scanned for a product that had none yet; saved onto the product after the form is saved. */
  barcode?: string;
}
export interface ParsedItem { product_name: string; quantity: number; unit_price: number; discount_amount: number }

let counter = 0;
export const newItem = (): ItemDraft => ({ key: `i${++counter}`, name: '', qty: '1', price: '', discount: '' });

export interface ItemsResult { items: ParsedItem[]; errors: Record<string, string>; subtotal: number }

/** Validates item rows. Returns parsed items (only if all rows are valid) and per-row error messages. */
export function parseItems(drafts: ItemDraft[]): ItemsResult {
  const errors: Record<string, string> = {};
  const items: ParsedItem[] = [];
  let cents = 0;
  if (drafts.length === 0) errors._ = 'Add at least one product';
  for (const d of drafts) {
    const quantity = parseQty(d.qty);
    const unit_price = parseMoney(d.price);
    const discount = parseMoneyOrZero(d.discount);
    if (d.name.trim().length === 0) errors[d.key] = 'Enter the product name';
    else if (quantity === null) errors[d.key] = 'Quantity must be a positive number (max 3 decimals)';
    else if (unit_price === null) errors[d.key] = 'Unit price must be a positive amount (max 2 decimals)';
    else if (discount === null) errors[d.key] = 'Discount must be a valid amount';
    else {
      const gross = lineCents(quantity, unit_price);
      if (toCents(discount) > gross) errors[d.key] = 'Discount cannot exceed the line amount';
      else {
        cents += gross - toCents(discount);
        items.push({ product_name: d.name.trim(), quantity, unit_price, discount_amount: discount });
      }
    }
  }
  return { items: Object.keys(errors).length ? [] : items, errors, subtotal: fromCents(cents) };
}

/**
 * A price below the usual selling price is shown as a discount: the unit price stays the usual price and the
 * difference goes into the line discount, so the customer sees what they saved. The line total does not change.
 * A higher price (or no usual price) is kept as typed.
 */
export function withUsualPrice(item: ParsedItem, usual: number | null | undefined): ParsedItem {
  if (!usual || toCents(item.unit_price) >= toCents(usual)) return item;
  const saved = lineCents(item.quantity, usual) - lineCents(item.quantity, item.unit_price);
  return { ...item, unit_price: usual, discount_amount: fromCents(saved + toCents(item.discount_amount)) };
}

/**
 * Next purchase number in the PUR-0001 style: one more than the highest PUR- number already used.
 * PUR keeps supplier purchases apart from customer invoices (INV-2026-001).
 * Numbers typed in another style (the supplier's own bill numbers) are ignored.
 */
export function nextPurchaseNumber(used: string[]): string {
  const max = used.reduce((m, n) => {
    const hit = /^PUR-(\d+)$/i.exec(n.trim());
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return `PUR-${String(max + 1).padStart(4, '0')}`;
}
