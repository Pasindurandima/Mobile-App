// Customer invoice logic. No React Native imports, so it is easy to test.
import { parseMoney, toCents } from './money';
import type { Invoice } from './types';

/** What the user sees. "Partly paid" and "Overdue" are worked out, they are not stored. */
export type InvoiceState = 'draft' | 'unpaid' | 'partial' | 'overdue' | 'paid' | 'cancelled';

export const paidCents = (i: Pick<Invoice, 'paid_amount'>) => toCents(i.paid_amount ?? 0);
/** Money still to come for a sent invoice. Drafts and cancelled invoices are not owed. */
export const owedCents = (i: Invoice) => (i.status === 'sent' ? toCents(i.total_amount) - paidCents(i) : 0);

export function invoiceState(i: Pick<Invoice, 'status' | 'due_date' | 'paid_amount'>, today: string): InvoiceState {
  if (i.status !== 'sent') return i.status;
  if (i.due_date < today) return 'overdue'; // due today is not late yet
  return paidCents(i) > 0 ? 'partial' : 'unpaid';
}

export const INVOICE_BADGE = {
  draft: { text: 'Draft', tone: 'muted' },
  unpaid: { text: 'Credit', tone: 'warn' },
  partial: { text: 'Partly paid', tone: 'info' },
  overdue: { text: 'Overdue', tone: 'danger' },
  paid: { text: 'Paid', tone: 'ok' },
  cancelled: { text: 'Cancelled', tone: 'muted' },
} as const;

/** Totals over a list of invoices. Drafts and cancelled invoices are left out. */
export function invoiceTotals(list: Invoice[], today: string) {
  const real = list.filter((i) => i.status === 'sent' || i.status === 'paid');
  const open = real.filter((i) => i.status === 'sent');
  return {
    soldCents: real.reduce((sum, i) => sum + toCents(i.total_amount), 0),
    paidCents: real.reduce((sum, i) => sum + paidCents(i), 0),
    owedCents: open.reduce((sum, i) => sum + owedCents(i), 0),
    unpaid: open.length,
    overdue: open.filter((i) => invoiceState(i, today) === 'overdue').length,
  };
}

export type PayMode = 'full' | 'part' | 'credit';
export interface PayPlan { receivedCents: number; changeCents: number; restCents: number; error: string | null }

/** Works out what to save from the amount the customer handed over. */
export function planPayment(mode: PayMode, given: string, balanceCents: number): PayPlan {
  const none = { receivedCents: 0, changeCents: 0, restCents: balanceCents };
  if (mode === 'credit') return { ...none, error: null };
  const amount = parseMoney(given);
  if (amount === null) return { ...none, error: 'Enter the amount the customer gave (max 2 decimals)' };
  const cents = toCents(amount);
  if (mode === 'full') {
    if (cents < balanceCents) return { ...none, error: 'This is less than the balance. Choose Part payment.' };
    // Only the invoice amount is saved. The rest is change to give back.
    return { receivedCents: balanceCents, changeCents: cents - balanceCents, restCents: 0, error: null };
  }
  if (cents >= balanceCents) return { ...none, error: 'This covers the whole balance. Choose Full payment.' };
  return { receivedCents: cents, changeCents: 0, restCents: balanceCents - cents, error: null };
}

/** Work that is not a product. Offered as buttons, and not added to the product catalog. */
export const CHARGES = ['Installation charge', 'Transport charge', 'Service charge'];
export const isCharge = (name: string) => CHARGES.some((c) => c.toLowerCase() === name.trim().toLowerCase());

/** Explains the error shown when migrations 007 and 008 have not been run yet. Other messages stay as they are. */
export const invoiceError = (message: string): string =>
  (/could not find the (table|function).*invoice/i.test(message)
    ? 'The database needs an update first. In the Supabase SQL Editor run supabase/migrations/007_invoices.sql (if you have not yet) and then 008_invoice_payments.sql.' : message);
