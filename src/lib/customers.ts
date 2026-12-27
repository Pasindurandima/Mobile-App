// Finding a customer from what the user typed. No React Native imports, so it is easy to test.
import type { Customer } from './types';

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
/** The last 9 digits, so 077 123 4567 and +94 77 123 4567 are the same number. */
const digits = (s: string | null) => (s ?? '').replace(/\D/g, '').slice(-9);

/** Up to 5 customers whose name or phone contains the typed text. Names that start with it come first. */
export function suggestCustomers(customers: Customer[], query: string, max = 5): Customer[] {
  const q = norm(query);
  if (!q) return [];
  const number = q.replace(/\D/g, '');
  const starts = (c: Customer) => (norm(c.customer_name).startsWith(q) ? 0 : 1);
  return customers
    .filter((c) => norm(c.customer_name).includes(q) || (number.length >= 3 && (c.phone ?? '').replace(/\D/g, '').includes(number)))
    .sort((a, b) => starts(a) - starts(b) || a.customer_name.localeCompare(b.customer_name))
    .slice(0, max);
}

export type CustomerMatch = { kind: 'existing'; customer: Customer } | { kind: 'new' } | { kind: 'choose' };

/**
 * Decides whether a typed name is an existing customer.
 * Same name with a different phone number is another person. Same name twice without a phone number must be chosen by the user.
 */
export function matchCustomer(customers: Customer[], name: string, phone: string): CustomerMatch {
  const named = customers.filter((c) => norm(c.customer_name) === norm(name));
  const typed = digits(phone);
  const same = typed ? named.filter((c) => digits(c.phone) === typed) : named;
  if (same.length === 1) return { kind: 'existing', customer: same[0] };
  if (same.length > 1) return typed ? { kind: 'existing', customer: same[0] } : { kind: 'choose' };
  const withoutPhone = named.filter((c) => !digits(c.phone));
  return withoutPhone.length === 1 ? { kind: 'existing', customer: withoutPhone[0] } : { kind: 'new' };
}
