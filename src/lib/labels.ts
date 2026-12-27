// Human-readable labels shared by several screens.
import type { PaymentMethod, PurchaseBalance, Role } from './types';

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' }, { value: 'bank_transfer', label: 'Bank transfer' }, { value: 'cheque', label: 'Cheque' },
  { value: 'card', label: 'Card' }, { value: 'other', label: 'Other' },
];
const METHOD: Record<string, string> = {
  cash: 'Cash', bank_transfer: 'Bank transfer', cheque: 'Cheque', card: 'Card', other: 'Other', return_credit: 'Return credit',
};
export const methodLabel = (m: PaymentMethod | string): string => METHOD[m] ?? m;

const ROLE: Record<Role, string> = { owner: 'Owner', admin: 'Admin', staff: 'Staff', viewer: 'Viewer' };
export const roleLabel = (r?: Role): string => (r ? ROLE[r] : '');

/** Paid / partly paid / unpaid, from the database view's amounts (cents compare, no float drift). */
export function paymentState(p: Pick<PurchaseBalance, 'outstanding' | 'paid_amount'>): 'paid' | 'partial' | 'unpaid' {
  if (Math.round(Number(p.outstanding) * 100) <= 0) return 'paid';
  return Math.round(Number(p.paid_amount) * 100) > 0 ? 'partial' : 'unpaid';
}
export const PAYMENT_STATE_BADGE = {
  paid: { text: 'Paid', tone: 'ok' },
  partial: { text: 'Partly paid', tone: 'info' },
  unpaid: { text: 'Unpaid', tone: 'muted' },
} as const;
