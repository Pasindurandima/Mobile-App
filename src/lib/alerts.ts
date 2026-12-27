// What each kind of alert looks like and which screen it opens. Alerts are made by the database
// (generate_due_notifications, migrations 002 and 015) each time the Dashboard opens.
import type { Tone } from '../components/ui';

export type AlertKind = 'due_soon' | 'overdue' | 'invoice_due' | 'invoice_overdue' | 'claim_ready' | 'low_stock' | 'order_unsent' | 'order_unpaid';
type Screen = '/purchases/[id]' | '/invoices/[id]' | '/claims/[id]' | '/inventory/[id]' | '/orders/[id]';

interface AlertLook { icon: string; tone: Tone; screen: Screen; unreadBorder: string; unreadBg: string }
const WARN = { unreadBorder: '#FDE68A', unreadBg: '#FFFDF5' };
const DANGER = { unreadBorder: '#FECACA', unreadBg: '#FFFBFB' };
const GOOD = { unreadBorder: '#BBF7D0', unreadBg: '#F7FEF9' };

const LOOKS: Record<AlertKind, AlertLook> = {
  due_soon: { icon: 'time-outline', tone: 'warn', screen: '/purchases/[id]', ...WARN },
  overdue: { icon: 'alert-circle-outline', tone: 'danger', screen: '/purchases/[id]', ...DANGER },
  invoice_due: { icon: 'receipt-outline', tone: 'warn', screen: '/invoices/[id]', ...WARN },
  invoice_overdue: { icon: 'receipt-outline', tone: 'danger', screen: '/invoices/[id]', ...DANGER },
  claim_ready: { icon: 'call-outline', tone: 'ok', screen: '/claims/[id]', ...GOOD },
  low_stock: { icon: 'cube-outline', tone: 'warn', screen: '/inventory/[id]', ...WARN },
  order_unsent: { icon: 'bicycle-outline', tone: 'warn', screen: '/orders/[id]', ...WARN },
  order_unpaid: { icon: 'cash-outline', tone: 'danger', screen: '/orders/[id]', ...DANGER },
};

/** An unknown kind (made by a newer database) still shows, as a plain alert that opens nothing. */
export function alertLook(kind: string): AlertLook | (Omit<AlertLook, 'screen'> & { screen: null }) {
  return (LOOKS as Record<string, AlertLook>)[kind] ?? { icon: 'notifications-outline', tone: 'info', screen: null, ...WARN };
}
