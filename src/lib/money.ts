// Money helpers. All arithmetic is done on integer cents to avoid floating-point drift.
// The database (NUMERIC) is always the source of truth; these helpers are for input
// validation, previews and formatting.

export const toCents = (v: number | string): number => Math.round(Number(v) * 100);
export const fromCents = (c: number): number => c / 100;

/**
 * Line amount in cents for quantity x unit price, rounded to 2 decimals the same way
 * PostgreSQL does in `round(quantity * unit_price, 2)` (half away from zero).
 * Works on whole numbers only (quantity in thousandths, price in cents), so a case like
 * 1.5 x 0.15 = 0.225 gives 0.23 like the database, not 0.22 from floating-point error.
 */
export function lineCents(quantity: number, unitPrice: number): number {
  const qtyThousandths = Math.round(quantity * 1000);
  return Math.round((qtyThousandths * toCents(unitPrice)) / 1000);
}

/** Parses "12,500.50" -> 12500.5. Returns null when invalid or not positive. */
export function parseMoney(input: string): number | null {
  const s = input.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/** Same as parseMoney but allows zero (used for optional discounts). */
export function parseMoneyOrZero(input: string): number | null {
  if (input.trim() === '') return 0;
  const s = input.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Number(s);
}

/** Parses a quantity with up to 3 decimals. */
export function parseQty(input: string): number | null {
  const s = input.trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

export function formatMoney(v: number | string | null | undefined, currency = 'LKR'): string {
  const n = Number(v ?? 0);
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface QuoteLineInput { quantity: number; unitPrice: number; discount: number }
export interface QuoteTotals { lineTotals: number[]; subtotal: number; discount: number; total: number }

/** Mirrors save_quotation() in schema.sql: line = round(qty*price,2) - lineDiscount. */
export function calcQuotation(lines: QuoteLineInput[], quotationDiscount: number): QuoteTotals {
  const netLineCents = lines.map((l) => lineCents(l.quantity, l.unitPrice) - toCents(l.discount));
  const subtotalCents = netLineCents.reduce((a, b) => a + b, 0);
  const discountCents = toCents(quotationDiscount);
  return {
    lineTotals: netLineCents.map(fromCents),
    subtotal: fromCents(subtotalCents),
    discount: fromCents(discountCents),
    total: fromCents(subtotalCents - discountCents),
  };
}
