// Stock and online order logic. No React Native imports, so it is easy to test.
import { toCents } from './money';

/** One row of the product_stock view. */
export interface ProductStock {
  product_id: string; business_id: string; product_name: string; unit: string | null; cost_price: number | null; selling_price: number | null;
  is_active: boolean; reorder_level: number | null; bought: number; sold: number; sent_online: number; adjusted: number; in_stock: number;
}
/** One row of the stock_movements view. quantity is + for in, - for out. */
export interface StockMovement { product_id: string; happened_on: string; kind: 'purchase' | 'invoice' | 'online_order' | 'adjustment' | 'return'; ref_id: string; ref_label: string; quantity: number; created_at: string }

/** none: nothing was ever bought, sold or counted, so there is nothing to track. */
export type StockState = 'none' | 'out' | 'low' | 'ok';

export function stockState(p: Pick<ProductStock, 'in_stock' | 'reorder_level' | 'bought' | 'sold' | 'sent_online' | 'adjusted'>): StockState {
  const touched = [p.bought, p.sold, p.sent_online, p.adjusted].some((n) => Number(n) !== 0) || p.reorder_level !== null;
  if (!touched) return 'none';
  if (Number(p.in_stock) <= 0) return 'out';
  return p.reorder_level !== null && Number(p.in_stock) <= Number(p.reorder_level) ? 'low' : 'ok';
}

export const STOCK_BADGE = {
  none: { text: 'Not tracked', tone: 'muted' },
  out: { text: 'Out of stock', tone: 'danger' },
  low: { text: 'Low stock', tone: 'warn' },
  ok: { text: 'In stock', tone: 'ok' },
} as const;

/** 12 -> "12", 1.5 -> "1.5", 2.25 kg -> "2.25 kg". */
export function formatQty(n: number, unit?: string | null): string {
  const v = Math.round(Number(n) * 1000) / 1000;
  return `${v.toLocaleString('en-US', { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ''}`;
}

/** Value of what is on the shelf at cost price. Products below zero or without a cost price add nothing. */
export const stockValueCents = (list: ProductStock[]) =>
  list.reduce((sum, p) => sum + (Number(p.in_stock) > 0 && p.cost_price ? Math.round(Number(p.in_stock) * toCents(p.cost_price)) : 0), 0);

/** Stock by product name (letter case and outer spaces ignored), for hints while typing an invoice or order. */
export function stockByName(list: ProductStock[]): Map<string, ProductStock> {
  return new Map(list.filter((p) => stockState(p) !== 'none').map((p) => [p.product_name.trim().toLowerCase(), p]));
}

/** Warning when an item asks for more than is in stock. Null when fine or not tracked. */
export function shortage(stock: Map<string, ProductStock>, name: string, qty: number | null): string | null {
  const p = stock.get(name.trim().toLowerCase());
  if (!p || qty === null || qty <= Number(p.in_stock)) return null;
  return Number(p.in_stock) <= 0 ? 'Out of stock' : `Only ${formatQty(p.in_stock, p.unit)} in stock`;
}

// ---------- Online orders (Daraz) ----------
export type OrderStatus = 'pending' | 'shipped' | 'delivered' | 'returned' | 'cancelled';
/** platform: the online shop pays later. cod: the courier collects cash and sends it. prepaid: the buyer paid first. */
export type PaymentType = 'platform' | 'cod' | 'prepaid';
export const PAYMENT_TYPES: { value: PaymentType; label: string }[] = [
  { value: 'platform', label: 'Daraz / online shop' }, { value: 'cod', label: 'Cash on delivery' }, { value: 'prepaid', label: 'Paid before delivery' },
];
export const PAYOUT_TEXT: Record<PaymentType, { from: string; expected: string; fee: string }> = {
  platform: { from: 'Payout from the online shop', expected: 'What the shop will pay you after its fees', fee: 'Shop fees' },
  cod: { from: 'Cash from the courier', expected: 'What the courier will send you after its fee', fee: 'Courier fee' },
  prepaid: { from: 'Payment from the buyer', expected: 'What the buyer paid you', fee: 'Difference' },
};
export interface OnlineOrder {
  id: string; business_id: string; channel: string; payment_type: PaymentType; order_number: string; order_date: string; status: OrderStatus;
  customer_name: string | null; customer_phone: string | null; delivery_address: string | null; courier: string | null; tracking_number: string | null; delivery_charge: number;
  total_amount: number; payout_amount: number | null; payout_on: string | null; notes: string | null; created_at: string;
}
export const ORDER_BADGE = {
  pending: { text: 'To send', tone: 'warn' },
  shipped: { text: 'Shipped', tone: 'info' },
  delivered: { text: 'Delivered', tone: 'ok' },
  returned: { text: 'Returned', tone: 'muted' },
  cancelled: { text: 'Cancelled', tone: 'muted' },
} as const;

/** The next steps shown as buttons, the same ones the database allows. */
export const ORDER_NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending: ['shipped', 'delivered', 'cancelled'],
  shipped: ['delivered', 'returned', 'cancelled'],
  delivered: ['returned'],
  returned: [],
  cancelled: [],
};

/** Orders whose money has not come in yet. Returned and cancelled orders are left out. */
export function waitingPayout(list: OnlineOrder[]): { cents: number; count: number } {
  const open = list.filter((o) => !o.payout_on && o.status !== 'returned' && o.status !== 'cancelled');
  return { cents: open.reduce((sum, o) => sum + toCents(o.payout_amount ?? o.total_amount), 0), count: open.length };
}

export const CHANNELS = ['Daraz', 'Facebook', 'WhatsApp', 'Phone call', 'Website', 'Other'];
export const COURIERS = ['Domex', 'Pronto', 'Koombiyo', 'Prompt Xpress', 'Royal Express', 'SL Post'];
/** Daraz pays later. Orders from anywhere else are usually cash on delivery. */
export const defaultPaymentType = (channel: string): PaymentType => (channel === 'Daraz' ? 'platform' : 'cod');

/** Explains the error shown when migration 009 has not been run yet. */
export const inventoryError = (message: string): string => {
  if (/could not find the (table|function|relation).*(stock|online_order)|reorder_level/i.test(message)) return 'The database needs an update first. Run supabase/migrations/009_inventory.sql in the Supabase SQL Editor.';
  if (/online_orders_number_unique/.test(message)) return 'This order number is already saved.';
  return message;
};
