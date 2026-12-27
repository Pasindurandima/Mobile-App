// Product catalog logic: suggestions, prices and form checks. No React Native imports, so it is easy to test.
import { z } from 'zod';
import { parseMoney } from './money';
import type { Product } from './types';

export type ProductKind = 'purchase' | 'quotation';
export const MAX_SUGGESTIONS = 5;

/** True when every typed word is somewhere in the name, in any order and any letter case. */
export function matchesProduct(name: string, query: string): boolean {
  const n = name.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => n.includes(word));
}

/** Best matches first: names starting with the text, then names with a word starting with it, then the rest (A to Z). */
export function suggestProducts(products: Product[], query: string, max = MAX_SUGGESTIONS): Product[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (name: string) => {
    const n = name.toLowerCase();
    return n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : 2;
  };
  return products
    .filter((p) => p.is_active && matchesProduct(p.product_name, q))
    .sort((a, b) => rank(a.product_name) - rank(b.product_name) || a.product_name.localeCompare(b.product_name))
    .slice(0, max);
}

/** Purchases use the cost price, quotations use the selling price. */
export const priceFor = (p: Product, kind: ProductKind): number | null => (kind === 'purchase' ? p.cost_price : p.selling_price);

/** Price as text for an input box: 1500 -> "1500", 250.5 -> "250.50", null -> "". */
export function priceInput(price: number | null): string {
  if (price === null) return '';
  const n = Number(price);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

const MAX_PRICE = 9_999_999_999.99; // numeric(12,2) in the database
const optionalPrice = z.string().trim()
  .refine((v) => v === '' || parseMoney(v) !== null, 'Enter an amount above 0 (max 2 decimals), or leave empty')
  .refine((v) => (parseMoney(v) ?? 0) <= MAX_PRICE, 'This amount is too large')
  .transform((v) => parseMoney(v));

/** Barcode, warranty and serial tracking (migration 012). Only sent when the user uses them, so older databases keep working. */
export const productExtrasSchema = z.object({
  barcode: z.string().trim().max(64, 'Use 64 characters or fewer').transform((v) => v || null),
  warranty_months: z.string().trim()
    .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) <= 120), 'Enter 0 to 120 months, or leave empty')
    .transform((v) => (v === '' ? null : Number(v))),
  track_serials: z.boolean(),
  alt_barcodes: z.array(z.string().trim().min(1).max(64, 'Use 64 characters or fewer')).max(10, 'Up to 10 other barcodes'),
});

export const productSchema = z.object({
  product_name: z.string().trim().min(1, 'Enter the product name'),
  unit: z.string().trim().max(20, 'Use 20 letters or fewer').transform((v) => v || null),
  cost_price: optionalPrice,
  selling_price: optionalPrice,
});
