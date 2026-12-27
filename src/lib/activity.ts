// What happened on each day: purchases, payments, invoices, money received, orders, payouts and quotations.
// No React Native imports, so it is easy to test.
import { localDateOf } from './dates';
import type { OnlineOrder } from './inventory';
import { methodLabel } from './labels';
import { toCents } from './money';
import type { Invoice, InvoicePayment, Payment, PurchaseBalance, Quotation } from './types';

export type ActivityKind = 'purchase' | 'supplier_payment' | 'invoice' | 'received' | 'order' | 'payout' | 'quotation';

/** Money direction for the day summary. Purchases, invoices, orders and quotations move no money on the day. */
export const MONEY_IN: ActivityKind[] = ['received', 'payout'];
export const MONEY_OUT: ActivityKind[] = ['supplier_payment'];

export interface ActivityItem {
  id: string; kind: ActivityKind; title: string; detail: string; cents: number;
  /** Struck through: a reversed payment or a cancelled order. Not counted in totals. */
  void?: boolean;
  link: { pathname: string; id: string };
}

/** Order of the sections, and how each is named. */
export const ACTIVITY: { kind: ActivityKind; label: string; icon: string; tone: 'primary' | 'danger' | 'info' | 'ok' | 'accent' | 'warn' }[] = [
  { kind: 'received', label: 'Money received', icon: 'arrow-down', tone: 'ok' },
  { kind: 'payout', label: 'Payouts from orders', icon: 'wallet-outline', tone: 'ok' },
  { kind: 'supplier_payment', label: 'Paid to suppliers', icon: 'arrow-up', tone: 'danger' },
  { kind: 'purchase', label: 'Purchases', icon: 'receipt-outline', tone: 'primary' },
  { kind: 'invoice', label: 'Invoices given', icon: 'document-outline', tone: 'info' },
  { kind: 'order', label: 'Orders', icon: 'cart-outline', tone: 'accent' },
  { kind: 'quotation', label: 'Quotations', icon: 'document-text-outline', tone: 'warn' },
];

export type ReceivedRow = Pick<InvoicePayment, 'id' | 'amount' | 'payment_method' | 'paid_on' | 'status' | 'invoice_id'> & {
  invoices: { invoice_number: string; customers: { customer_name: string } | null } | null;
};

export interface ActivitySources {
  purchases?: PurchaseBalance[]; shopNames?: Map<string, string>; payments?: Payment[]; invoices?: Invoice[];
  received?: ReceivedRow[]; orders?: OnlineOrder[]; quotations?: Quotation[];
}

/** Everything that happened, by day (yyyy-mm-dd). Drafts are left out: nothing was given to anyone yet. */
export function buildActivity(s: ActivitySources): Map<string, ActivityItem[]> {
  const days = new Map<string, ActivityItem[]>();
  const add = (date: string | null | undefined, item: ActivityItem) => {
    if (!date) return;
    days.set(date, [...(days.get(date) ?? []), item]);
  };
  for (const p of s.purchases ?? []) {
    add(p.purchase_date, { id: p.purchase_id, kind: 'purchase', title: s.shopNames?.get(p.shop_id) ?? 'Supplier', detail: `Invoice ${p.invoice_number}`, cents: toCents(p.total_amount), link: { pathname: '/purchases/[id]', id: p.purchase_id } });
  }
  for (const p of s.payments ?? []) {
    add(localDateOf(p.payment_date), { id: p.id, kind: 'supplier_payment', title: p.shops?.shop_name ?? 'Supplier', detail: methodLabel(p.payment_method), cents: toCents(p.amount), void: p.status === 'reversed', link: { pathname: '/payments/[id]', id: p.id } });
  }
  for (const i of s.invoices ?? []) {
    if (i.status !== 'sent' && i.status !== 'paid') continue;
    add(i.invoice_date, { id: i.id, kind: 'invoice', title: i.customers?.customer_name ?? 'Customer', detail: i.invoice_number, cents: toCents(i.total_amount), link: { pathname: '/invoices/[id]', id: i.id } });
  }
  for (const r of s.received ?? []) {
    if (r.payment_method === 'return_credit') continue;
    add(r.paid_on, { id: r.id, kind: 'received', title: r.invoices?.customers?.customer_name ?? 'Customer', detail: `${r.invoices?.invoice_number ?? ''} · ${methodLabel(r.payment_method)}`, cents: toCents(r.amount), void: r.status === 'reversed', link: { pathname: '/invoices/[id]', id: r.invoice_id } });
  }
  for (const o of s.orders ?? []) {
    const name = o.customer_name || `${o.channel} order`;
    add(o.order_date, { id: o.id, kind: 'order', title: name, detail: `${o.channel} ${o.order_number}`, cents: toCents(o.total_amount), void: o.status === 'cancelled' || o.status === 'returned', link: { pathname: '/orders/[id]', id: o.id } });
    if (o.payout_on && o.payout_amount !== null) {
      add(o.payout_on, { id: `${o.id}-payout`, kind: 'payout', title: name, detail: `${o.channel} ${o.order_number}`, cents: toCents(o.payout_amount), link: { pathname: '/orders/[id]', id: o.id } });
    }
  }
  for (const q of s.quotations ?? []) {
    add(q.quotation_date, { id: q.id, kind: 'quotation', title: q.customers?.customer_name ?? 'Customer', detail: q.quotation_number, cents: toCents(q.total_amount), link: { pathname: '/quotations/[id]', id: q.id } });
  }
  return days;
}

/** The day's items grouped in the fixed section order, with totals (void items not counted). */
export function daySections(items: ActivityItem[]) {
  return ACTIVITY.map((a) => {
    const list = items.filter((i) => i.kind === a.kind);
    return { ...a, items: list, cents: list.filter((i) => !i.void).reduce((n, i) => n + i.cents, 0) };
  }).filter((s) => s.items.length);
}

/** Money that came in and went out on the day. */
export function dayMoney(items: ActivityItem[]) {
  const sum = (kinds: ActivityKind[]) => items.filter((i) => !i.void && kinds.includes(i.kind)).reduce((n, i) => n + i.cents, 0);
  return { inCents: sum(MONEY_IN), outCents: sum(MONEY_OUT) };
}
