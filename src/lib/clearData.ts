// Clear data: the sections that can be deleted. No React Native imports, so it is easy to test.
// Keep in step with _clear_sections and _clear_needs in supabase/migrations/010_clear_data.sql.
export type Section = 'purchases' | 'suppliers' | 'invoices' | 'quotations' | 'customers' | 'orders' | 'stock' | 'products' | 'expenses' | 'alerts' | 'design' | 'claims';

export const SECTIONS: { key: Section; label: string; detail: string; icon: string }[] = [
  { key: 'purchases', label: 'Purchases and supplier payments', detail: 'Credit purchases, their products, and payments to suppliers', icon: 'receipt-outline' },
  { key: 'suppliers', label: 'Suppliers', detail: 'The supplier list', icon: 'storefront-outline' },
  { key: 'invoices', label: 'Customer invoices', detail: 'Invoices and the money received for them', icon: 'document-outline' },
  { key: 'quotations', label: 'Quotations', detail: 'All quotations', icon: 'document-text-outline' },
  { key: 'customers', label: 'Customers', detail: 'The customer list', icon: 'people-outline' },
  { key: 'orders', label: 'Orders and deliveries', detail: 'Daraz, cash on delivery and paid-first orders', icon: 'cart-outline' },
  { key: 'stock', label: 'Stock counts', detail: 'Opening stock, counts and damaged items', icon: 'layers-outline' },
  { key: 'products', label: 'Products', detail: 'The product list with prices', icon: 'cube-outline' },
  { key: 'expenses', label: 'Expenses', detail: 'Recorded expenses', icon: 'wallet-outline' },
  { key: 'alerts', label: 'Alerts', detail: 'Due-date alerts', icon: 'notifications-outline' },
  { key: 'design', label: 'Logo and document design', detail: 'Logo, colours and quotation settings', icon: 'color-palette-outline' },
  { key: 'claims', label: 'Warranty claims', detail: 'Claims and their history (needs migration 013)', icon: 'construct-outline' },
];

/** A section that others depend on: deleting suppliers deletes their purchases too, and so on. */
export const NEEDS: Partial<Record<Section, Section[]>> = { suppliers: ['purchases'], customers: ['quotations', 'invoices'], products: ['stock'] };

/** The chosen sections plus those they need, in the list order. */
export function withNeeds(chosen: Section[]): Section[] {
  const all = new Set<Section>(chosen);
  for (const s of chosen) for (const n of NEEDS[s] ?? []) all.add(n);
  return SECTIONS.map((s) => s.key).filter((k) => all.has(k));
}

/** Which chosen section forces this one in, if any. */
export const forcedBy = (key: Section, chosen: Section[]): Section | undefined => chosen.find((c) => (NEEDS[c] ?? []).includes(key));

export const recordCount = (counts: Partial<Record<Section, number>>, sections: Section[]) => sections.reduce((n, s) => n + (counts[s] ?? 0), 0);

export const clearError = (message: string): string => {
  if (/could not find the function.*(business_data_counts|clear_business_data|export_business_data)/i.test(message)) return 'The database needs an update first. Run supabase/migrations/010_clear_data.sql in the Supabase SQL Editor.';
  if (/confirm your password/i.test(message)) return 'Your password check has expired. Enter your password again.';
  return message;
};
