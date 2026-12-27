import { clearError, forcedBy, recordCount, SECTIONS, withNeeds } from '../src/lib/clearData';

test('choosing suppliers, customers or products takes what depends on them', () => {
  expect(withNeeds(['suppliers'])).toEqual(['purchases', 'suppliers']);
  expect(withNeeds(['customers'])).toEqual(['invoices', 'quotations', 'customers']);
  expect(withNeeds(['products', 'alerts'])).toEqual(['stock', 'products', 'alerts']);
  expect(withNeeds(['quotations'])).toEqual(['quotations']);
  expect(withNeeds([])).toEqual([]);
});

test('forcedBy names the section that pulls another one in', () => {
  expect(forcedBy('purchases', ['suppliers'])).toBe('suppliers');
  expect(forcedBy('purchases', ['customers'])).toBeUndefined();
});

test('recordCount adds the counts of the sections, missing ones as 0', () => {
  expect(recordCount({ purchases: 3, suppliers: 2 }, ['purchases', 'suppliers', 'expenses'])).toBe(5);
});

test('every section appears once', () => expect(new Set(SECTIONS.map((s) => s.key)).size).toBe(SECTIONS.length));

test('errors are explained', () => {
  expect(clearError('Could not find the function public.clear_business_data(p_business, p_sections) in the schema cache')).toContain('010_clear_data.sql');
  expect(clearError('Please confirm your password again')).toContain('expired');
});
