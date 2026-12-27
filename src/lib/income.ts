// "Money received": totals of customer payments for a period. No React Native imports, so it is easy to test.
import { addDaysISO, daysBetween } from './dates';
import { toCents } from './money';
import type { OnlineOrder, PaymentType } from './inventory';
import type { InvoicePayment, PaymentMethod } from './types';

export type Period = 'today' | 'week' | 'month' | 'last_month' | 'year' | 'custom';
export interface Range { from: string; to: string }

/** First and last day of a period, around `today` (yyyy-mm-dd). Weeks start on Monday. */
export function periodRange(period: Exclude<Period, 'custom'>, today: string): Range {
  const [y, m] = today.split('-').map(Number);
  const monthStart = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}-01`;
  switch (period) {
    case 'today': return { from: today, to: today };
    case 'week': {
      const weekday = (new Date(`${today}T00:00:00`).getDay() + 6) % 7; // Monday = 0
      return { from: addDaysISO(today, -weekday), to: today };
    }
    case 'month': return { from: monthStart(y, m), to: today };
    case 'last_month': {
      const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
      return { from: monthStart(py, pm), to: addDaysISO(monthStart(y, m), -1) };
    }
    case 'year': return { from: `${y}-01-01`, to: today };
  }
}

export type ReceivedPayment = Pick<InvoicePayment, 'id' | 'amount' | 'payment_method' | 'paid_on' | 'status'> & {
  invoice_id: string; invoices: { invoice_number: string; customer_id: string; customers: { customer_name: string } | null } | null;
};

/** Where money came from: a customer invoice, or an order paid by the online shop, the courier (cash on delivery) or the buyer. */
export type IncomeSource = 'invoice' | PaymentType;
export const SOURCE_LABEL: Record<IncomeSource, string> = { invoice: 'Customer invoices', platform: 'Daraz / online shops', cod: 'Cash on delivery', prepaid: 'Paid before delivery' };
/** An order whose money has arrived. Only these fields are needed. */
export type PaidOrder = Pick<OnlineOrder, 'id' | 'channel' | 'order_number' | 'payment_type' | 'customer_name' | 'payout_amount' | 'payout_on'>;

/** Money paid back to a customer on a return (migration 013). It is taken off the money received. */
export interface Refund { id: string; return_number: string; invoice_id: string; return_date: string; refund_amount: number; refund_method: PaymentMethod | null; status: 'done' | 'void';
  customers?: { customer_name: string } | null; customer_id?: string }

/** One line in the list of money received. Refunds are lines below 0. */
export interface IncomeEntry { id: string; cents: number; date: string; source: IncomeSource; title: string; detail: string; method: PaymentMethod | null; link: { invoice: string } | { order: string } }

export interface Bucket { key: string; label: string; cents: number }
export interface IncomeSummary {
  totalCents: number; count: number;
  /** Only invoice payments: for orders the way the money travelled is not recorded. */
  byMethod: { method: PaymentMethod; cents: number }[];
  bySource: { source: IncomeSource; cents: number }[];
  byCustomer: { id: string; name: string; cents: number }[];
  /** One bar per day for up to 62 days, otherwise one per month. Empty days and months are included. */
  series: Bucket[];
  entries: IncomeEntry[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Adds up the money received inside the range: active invoice payments and paid orders, less refunds.
 * Reversed payments never count, and neither does return credit (no money changed hands).
 */
export function summarizeIncome(all: ReceivedPayment[], { from, to }: Range, orders: PaidOrder[] = [], refunds: Refund[] = []): IncomeSummary {
  const inRange = (d: string | null): d is string => !!d && d >= from && d <= to;
  const payments = all.filter((p) => p.status === 'active' && p.payment_method !== 'return_credit' && inRange(p.paid_on));
  const paidOrders = orders.filter((o) => inRange(o.payout_on) && o.payout_amount !== null);
  const add = <K>(map: Map<K, number>, key: K, cents: number) => map.set(key, (map.get(key) ?? 0) + cents);
  const methods = new Map<PaymentMethod, number>();
  const sources = new Map<IncomeSource, number>();
  const entries: IncomeEntry[] = [];
  const customers = new Map<string, number>();
  const names = new Map<string, string>();
  const days = new Map<string, number>();
  let totalCents = 0;
  for (const p of payments) {
    const cents = toCents(p.amount);
    totalCents += cents;
    add(methods, p.payment_method as PaymentMethod, cents);
    add(days, p.paid_on, cents);
    add(sources, 'invoice', cents);
    if (p.invoices) {
      add(customers, p.invoices.customer_id, cents);
      names.set(p.invoices.customer_id, p.invoices.customers?.customer_name ?? 'Customer');
    }
    entries.push({ id: p.id, cents, date: p.paid_on, source: 'invoice', method: p.payment_method as PaymentMethod, title: p.invoices?.customers?.customer_name ?? 'Customer', detail: p.invoices?.invoice_number ?? '', link: { invoice: p.invoice_id } });
  }
  for (const o of paidOrders) {
    const cents = toCents(o.payout_amount!);
    totalCents += cents;
    add(days, o.payout_on!, cents);
    add(sources, o.payment_type, cents);
    entries.push({ id: o.id, cents, date: o.payout_on!, source: o.payment_type, method: null, title: o.customer_name || `${o.channel} order`, detail: `${o.channel} ${o.order_number}`, link: { order: o.id } });
  }
  for (const r of refunds) {
    if (r.status !== 'done' || !inRange(r.return_date) || !(Number(r.refund_amount) > 0)) continue;
    const cents = -toCents(r.refund_amount);
    totalCents += cents;
    add(days, r.return_date, cents);
    add(sources, 'invoice', cents);
    if (r.refund_method) add(methods, r.refund_method, cents);
    if (r.customer_id) { add(customers, r.customer_id, cents); if (!names.has(r.customer_id)) names.set(r.customer_id, r.customers?.customer_name ?? 'Customer'); }
    entries.push({ id: r.id, cents, date: r.return_date, source: 'invoice', method: r.refund_method, title: `Refund · ${r.customers?.customer_name ?? 'Customer'}`, detail: r.return_number, link: { invoice: r.invoice_id } });
  }
  entries.sort((a, b) => b.date.localeCompare(a.date));

  const series: Bucket[] = [];
  if (daysBetween(from, to) <= 61) {
    for (let d = from; d <= to; d = addDaysISO(d, 1)) series.push({ key: d, label: String(Number(d.slice(8))), cents: days.get(d) ?? 0 });
  } else {
    const months = new Map<string, number>();
    for (const [d, c] of days) add(months, d.slice(0, 7), c);
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonth(m)) series.push({ key: m, label: MONTHS[Number(m.slice(5)) - 1], cents: months.get(m) ?? 0 });
  }
  const sorted = <K>(map: Map<K, number>) => [...map.entries()].sort((a, b) => b[1] - a[1]);
  return {
    totalCents, count: entries.length, entries, series,
    bySource: sorted(sources).map(([source, cents]) => ({ source, cents })),
    byMethod: sorted(methods).map(([method, cents]) => ({ method, cents })),
    byCustomer: sorted(customers).map(([id, cents]) => ({ id, name: names.get(id)!, cents })),
  };
}

function nextMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
