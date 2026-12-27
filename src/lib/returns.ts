// Customer returns (migration 013). No React Native imports, so it is easy to test.
import { toCents } from './money';
import type { Invoice, PaymentMethod, QuotationItem } from './types';

export interface SalesReturnItem { id: string; return_id: string; line_no: number; product_name: string; quantity: number; unit_value: number; restock: boolean; serials: string[] }
export interface SalesReturn {
  id: string; business_id: string; return_number: string; invoice_id: string; customer_id: string; return_date: string; reason: string | null;
  value_amount: number; credit_amount: number; refund_amount: number; refund_method: PaymentMethod | null;
  status: 'done' | 'void'; void_reason: string | null; created_at: string;
  invoices?: { invoice_number: string } | null; customers?: { customer_name: string; phone: string | null } | null;
  sales_return_items?: SalesReturnItem[];
}
export type InvoiceLine = QuotationItem & { line_no: number };

/** One invoice line and how much of it can still come back. unitCents: one unit's share of the invoice total, after discounts. */
export interface ReturnLine { line_no: number; product_name: string; sold: number; returned: number; left: number; unitCents: number }

/** Same sum as create_sales_return in the database, so the preview matches what is saved. */
export function unitValueCents(line: Pick<QuotationItem, 'line_total' | 'quantity'>, inv: Pick<Invoice, 'subtotal' | 'total_amount'>): number {
  const sub = Number(inv.subtotal);
  if (!(sub > 0) || !(Number(line.quantity) > 0)) return 0;
  return Math.round((Number(line.line_total) / Number(line.quantity)) * (Number(inv.total_amount) / sub) * 100);
}

export function returnLines(lines: InvoiceLine[], inv: Pick<Invoice, 'subtotal' | 'total_amount'>, earlier: SalesReturn[]): ReturnLine[] {
  const back = new Map<number, number>();
  for (const r of earlier) {
    if (r.status !== 'done') continue;
    for (const it of r.sales_return_items ?? []) back.set(it.line_no, (back.get(it.line_no) ?? 0) + Number(it.quantity));
  }
  return lines.map((l) => {
    const returned = back.get(l.line_no) ?? 0;
    const sold = Number(l.quantity);
    return { line_no: l.line_no, product_name: l.product_name, sold, returned, left: Math.max(0, Math.round((sold - returned) * 1000) / 1000), unitCents: unitValueCents(l, inv) };
  });
}

/**
 * How the money of a return is settled. First it is taken off what the customer still owes (credit);
 * the rest can be paid back, but never more than the customer really paid (less earlier refunds).
 */
export function returnSplit({ valueCents, inv, realPaidCents, earlier }: {
  valueCents: number; inv: Pick<Invoice, 'total_amount' | 'paid_amount'>; realPaidCents: number; earlier: SalesReturn[];
}): { valueCents: number; creditCents: number; refundableCents: number } {
  const done = earlier.filter((r) => r.status === 'done');
  const prevValue = done.reduce((n, r) => n + toCents(r.value_amount), 0);
  const refunded = done.reduce((n, r) => n + toCents(r.refund_amount), 0);
  const total = toCents(inv.total_amount);
  const value = Math.min(valueCents, Math.max(total - prevValue, 0));
  const credit = Math.min(value, Math.max(total - toCents(inv.paid_amount ?? 0), 0));
  return { valueCents: value, creditCents: credit, refundableCents: Math.max(Math.min(value - credit, realPaidCents - refunded), 0) };
}

export const returnError = (message: string) =>
  /could not find the (table|relation|function).*(sales_return|create_sales_return|void_sales_return)|sales_returns/i.test(message) && /find|exist/i.test(message)
    ? 'Returns need a database update. Run supabase/migrations/013_returns_claims.sql in the Supabase SQL Editor.' : message;
