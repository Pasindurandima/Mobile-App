import { toCents, fromCents } from './money';

export interface OpenInvoice {
  id: string;
  purchaseDate: string; // yyyy-mm-dd
  createdAt: string;    // ISO timestamp, tie-breaker
  outstanding: number;
}
export interface Allocation { purchaseId: string; amount: number }

/** FIFO plan: oldest invoice first (purchase date, then creation time). Mirrors _allocate() in schema.sql. */
export function planFifo(invoices: OpenInvoice[], paymentAmount: number) {
  let credit = toCents(paymentAmount);
  const sorted = [...invoices]
    .filter((i) => toCents(i.outstanding) > 0)
    .sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate) || a.createdAt.localeCompare(b.createdAt));
  const allocations: Allocation[] = [];
  for (const inv of sorted) {
    if (credit <= 0) break;
    const apply = Math.min(credit, toCents(inv.outstanding));
    allocations.push({ purchaseId: inv.id, amount: fromCents(apply) });
    credit -= apply;
  }
  return { allocations, unallocated: fromCents(credit) };
}

/** Returns an error message, or null when a manual allocation is valid. */
export function validateManual(invoices: OpenInvoice[], allocations: Allocation[], paymentAmount: number): string | null {
  let used = 0;
  const seen = new Set<string>();
  for (const a of allocations) {
    const inv = invoices.find((i) => i.id === a.purchaseId);
    if (!inv) return 'Selected invoice does not belong to this shop';
    if (seen.has(a.purchaseId)) return 'An invoice was selected twice';
    seen.add(a.purchaseId);
    if (toCents(a.amount) <= 0) return 'Allocation amounts must be positive';
    if (toCents(a.amount) > toCents(inv.outstanding)) return 'Allocation exceeds the invoice outstanding amount';
    used += toCents(a.amount);
  }
  if (used > toCents(paymentAmount)) return 'Allocations exceed the payment amount';
  return null;
}
