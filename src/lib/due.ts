// Invoice due-date status. Pure functions: `today` is passed in, so they are easy to test.
import { daysBetween } from './dates';
import { toCents } from './money';
import type { PurchaseBalance } from './types';

export type DueStatus = 'overdue' | 'due_soon' | 'partial' | 'unpaid' | 'paid';

/** Same 3-day window the database uses for "Payment due soon" alerts. */
export const DUE_SOON_DAYS = 3;

export const DUE_STATUS = {
  overdue: { label: 'Overdue', tone: 'danger' },
  due_soon: { label: 'Due soon', tone: 'warn' },
  partial: { label: 'Partly paid', tone: 'info' },
  unpaid: { label: 'Not due yet', tone: 'muted' },
  paid: { label: 'Paid', tone: 'ok' },
} as const;

type Invoice = Pick<PurchaseBalance, 'due_date' | 'outstanding' | 'paid_amount'>;

/**
 * One status per invoice, most important first: paid, overdue, due soon, partly paid, not due yet.
 * A fully paid invoice is never overdue, whatever its due date.
 */
export function dueStatus(p: Invoice, today: string): DueStatus {
  if (toCents(p.outstanding) <= 0) return 'paid';
  if (p.due_date) {
    const left = daysBetween(today, p.due_date);
    if (left < 0) return 'overdue';
    if (left <= DUE_SOON_DAYS) return 'due_soon';
  }
  return toCents(p.paid_amount) > 0 ? 'partial' : 'unpaid';
}

/** "10 days overdue", "Due today", "Due in 2 days", "No due date". */
export function dueText(p: Invoice, today: string): string {
  if (toCents(p.outstanding) <= 0) return 'Fully paid';
  if (!p.due_date) return 'No due date';
  const left = daysBetween(today, p.due_date);
  const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  if (left < 0) return `${days(-left)} overdue`;
  return left === 0 ? 'Due today' : `Due in ${days(left)}`;
}

const ORDER: DueStatus[] = ['overdue', 'due_soon', 'partial', 'unpaid', 'paid'];
/** The most urgent status among invoices sharing a calendar day. */
export const worstStatus = (list: DueStatus[]): DueStatus => ORDER.find((s) => list.includes(s)) ?? 'paid';

/** Outstanding total in cents. */
export const outstandingCents = (list: Invoice[]): number => list.reduce((sum, p) => sum + toCents(p.outstanding), 0);

/** Weeks (Monday first) for a month like "2026-12"; null marks cells outside the month. */
export function monthGrid(ym: string): (string | null)[][] {
  const [y, m] = ym.split('-').map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
