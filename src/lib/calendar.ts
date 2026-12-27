// Payment calendar: money to pay suppliers and money to collect from customers, by due date.
// No React Native imports, so it is easy to test.
import { DueStatus, dueStatus, dueText } from './due';
import { fromCents, toCents } from './money';
import type { Invoice, PurchaseBalance } from './types';

/** pay: a supplier purchase not fully paid. collect: a customer invoice not fully paid. */
export type EntryKind = 'pay' | 'collect';

export interface CalendarEntry {
  id: string; kind: EntryKind; dueDate: string | null; name: string; number: string;
  totalCents: number; paidCents: number; outstandingCents: number; status: DueStatus;
  /** For a purchase: the supplier, used by "Pay". */
  shopId?: string;
}

export function fromPurchase(p: PurchaseBalance, shopName: string, today: string): CalendarEntry {
  return {
    id: p.purchase_id, kind: 'pay', dueDate: p.due_date, name: shopName, number: p.invoice_number, shopId: p.shop_id,
    totalCents: toCents(p.total_amount), paidCents: toCents(p.paid_amount), outstandingCents: Math.max(0, toCents(p.outstanding)),
    status: dueStatus(p, today),
  };
}

/** Only invoices given to the customer count. Drafts and cancelled invoices are not owed. */
export function fromInvoice(i: Invoice, today: string): CalendarEntry | null {
  if (i.status !== 'sent' && i.status !== 'paid') return null;
  const total = toCents(i.total_amount), paid = toCents(i.paid_amount ?? (i.status === 'paid' ? i.total_amount : 0));
  const outstanding = Math.max(0, total - paid);
  return {
    id: i.id, kind: 'collect', dueDate: i.due_date, name: i.customers?.customer_name ?? 'Customer', number: i.invoice_number,
    totalCents: total, paidCents: paid, outstandingCents: outstanding,
    status: dueStatus({ due_date: i.due_date, outstanding: fromCents(outstanding), paid_amount: fromCents(paid) }, today),
  };
}

export const entryDueText = (e: CalendarEntry, today: string) =>
  dueText({ due_date: e.dueDate, outstanding: fromCents(e.outstandingCents), paid_amount: fromCents(e.paidCents) }, today);

export function groupByDay(entries: CalendarEntry[]): Map<string, CalendarEntry[]> {
  const m = new Map<string, CalendarEntry[]>();
  for (const e of entries) if (e.dueDate) m.set(e.dueDate, [...(m.get(e.dueDate) ?? []), e]);
  return m;
}

/** The first day on or after `from` with something still to pay or collect. */
export function nextDueDay(entries: CalendarEntry[], from: string): string | null {
  return entries.filter((e) => e.dueDate && e.dueDate >= from && e.outstandingCents > 0).map((e) => e.dueDate!).sort()[0] ?? null;
}

/**
 * Still to pay and to collect for entries due in a month ("2026-12"). For the current month (give `today`),
 * money that was due in earlier months and is still open counts too: it has to be paid now. Those amounts are
 * also given on their own (overdue...), and so are open records with no due date, which no month can count.
 */
export function monthTotals(entries: CalendarEntry[], month: string, today?: string) {
  const current = !!today && today.slice(0, 7) === month;
  const open = entries.filter((e) => e.outstandingCents > 0);
  const earlier = (e: CalendarEntry) => current && !!e.dueDate && e.dueDate < `${month}-01`;
  const inMonth = open.filter((e) => e.dueDate?.startsWith(month) || earlier(e));
  const of = (list: CalendarEntry[], kind: EntryKind) => list.filter((e) => e.kind === kind);
  const cents = (list: CalendarEntry[]) => list.reduce((n, e) => n + e.outstandingCents, 0);
  const noDate = open.filter((e) => !e.dueDate);
  return {
    payCents: cents(of(inMonth, 'pay')), pay: of(inMonth, 'pay').length,
    collectCents: cents(of(inMonth, 'collect')), collect: of(inMonth, 'collect').length,
    overduePayCents: cents(of(inMonth.filter(earlier), 'pay')), overdueCollectCents: cents(of(inMonth.filter(earlier), 'collect')),
    noDatePayCents: cents(of(noDate, 'pay')), noDatePay: of(noDate, 'pay').length,
    noDateCollectCents: cents(of(noDate, 'collect')), noDateCollect: of(noDate, 'collect').length,
  };
}

/** Totals over every open entry, for the top of the screen. */
export function openTotals(entries: CalendarEntry[]) {
  const open = entries.filter((e) => e.outstandingCents > 0);
  const of = (kind: EntryKind, overdueOnly = false) => open.filter((e) => e.kind === kind && (!overdueOnly || e.status === 'overdue'));
  const cents = (list: CalendarEntry[]) => list.reduce((n, e) => n + e.outstandingCents, 0);
  return {
    payCents: cents(of('pay')), overduePayCents: cents(of('pay', true)), overduePay: of('pay', true).length,
    collectCents: cents(of('collect')), overdueCollectCents: cents(of('collect', true)), overdueCollect: of('collect', true).length,
    noDueDate: open.filter((e) => !e.dueDate).length,
  };
}
