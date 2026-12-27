// Warranty claims (migration 013). No React Native imports, so it is easy to test.
import { daysBetween, formatDate } from './dates';
import type { Tone } from '../components/ui';

export type ClaimStatus = 'received' | 'at_supplier' | 'ready' | 'closed';
export type ClaimOutcome = 'repaired' | 'replaced' | 'rejected';
export type ClaimAction = 'received' | 'sent' | 'repaired' | 'replaced' | 'rejected' | 'handed_over' | 'note';

export interface WarrantyClaim {
  id: string; business_id: string; claim_number: string; serial_id: string | null; serial_text: string | null;
  product_id: string | null; product_name: string; customer_id: string | null; customer_name: string; customer_phone: string | null;
  invoice_id: string | null; order_id: string | null; problem: string; received_on: string; warranty_until: string | null; in_warranty: boolean;
  status: ClaimStatus; outcome: ClaimOutcome | null; shop_id: string | null; sent_on: string | null; back_on: string | null; closed_on: string | null;
  replacement_serial_id: string | null; replaced_from_stock: boolean; charge: number | null; created_at: string;
  shops?: { shop_name: string } | null; invoices?: { invoice_number: string } | null;
}
export interface ClaimEvent { id: string; claim_id: string; action: ClaimAction; happened_on: string; note: string | null; created_at: string }

export const CLAIM_STATUS: Record<ClaimStatus, { text: string; tone: Tone; icon: string }> = {
  received: { text: 'With you', tone: 'warn', icon: 'construct-outline' },
  at_supplier: { text: 'At supplier', tone: 'info', icon: 'storefront-outline' },
  ready: { text: 'Ready to hand over', tone: 'ok', icon: 'checkmark-circle-outline' },
  closed: { text: 'Handed over', tone: 'muted', icon: 'archive-outline' },
};
export const OUTCOME: Record<ClaimOutcome, string> = { repaired: 'Repaired', replaced: 'Replaced with a new unit', rejected: 'Rejected (not covered)' };
export const EVENT: Record<ClaimAction, { text: string; icon: string; tone: Tone }> = {
  received: { text: 'Received from the customer', icon: 'download-outline', tone: 'warn' },
  sent: { text: 'Sent to the supplier', icon: 'paper-plane-outline', tone: 'info' },
  repaired: { text: 'Repaired', icon: 'construct-outline', tone: 'ok' },
  replaced: { text: 'Replaced', icon: 'swap-horizontal-outline', tone: 'ok' },
  rejected: { text: 'Rejected', icon: 'close-circle-outline', tone: 'danger' },
  handed_over: { text: 'Handed over to the customer', icon: 'hand-left-outline', tone: 'muted' },
  note: { text: 'Note', icon: 'chatbox-ellipses-outline', tone: 'muted' },
};

/** Filter groups on the claims list. */
export type ClaimFilter = 'open' | ClaimStatus | 'all';
export const matchesFilter = (c: Pick<WarrantyClaim, 'status'>, f: ClaimFilter) => (f === 'all' ? true : f === 'open' ? c.status !== 'closed' : c.status === f);

/** Days since the unit came in, up to the day it was handed over. */
export const claimDays = (c: Pick<WarrantyClaim, 'received_on' | 'closed_on'>, today: string) => Math.max(0, daysBetween(c.received_on, c.closed_on ?? today));

export function claimSearch(c: WarrantyClaim, text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  return [c.claim_number, c.product_name, c.customer_name, c.customer_phone, c.serial_text].some((v) => v?.toLowerCase().includes(q));
}

/** A message for the customer about where the claim is. */
export function claimMessage(c: WarrantyClaim, business: string, newSerial?: string | null, money: (n: number) => string = String): string {
  const unit = `${c.product_name}${c.serial_text ? ` (S/N ${c.serial_text})` : ''}`;
  const head = `Hello ${c.customer_name}, this is ${business} about your warranty claim ${c.claim_number} for ${unit}.`;
  switch (c.status) {
    case 'received': return `${head} We received it on ${formatDate(c.received_on)} and are checking it. We will let you know.`;
    case 'at_supplier': return `${head} It was sent to the supplier on ${formatDate(c.sent_on)}. We will tell you when it is back.`;
    case 'ready':
      return `${head} ${c.outcome === 'replaced' ? `It was replaced with a new unit${newSerial ? ` (S/N ${newSerial})` : ''}.` : c.outcome === 'repaired' ? 'It has been repaired.' : 'The supplier did not accept it under warranty.'}`
        + `${c.charge ? ` Charge: ${money(Number(c.charge))}.` : ''} You can collect it from us.`;
    case 'closed': return `${head} It was handed over on ${formatDate(c.closed_on)}. Thank you.`;
  }
}

export const claimError = (message: string) =>
  /warranty_claim|open_warranty_claim|update_warranty_claim/i.test(message) && /could not find|does not exist/i.test(message)
    ? 'Warranty claims need a database update. Run supabase/migrations/013_returns_claims.sql in the Supabase SQL Editor.' : message;
