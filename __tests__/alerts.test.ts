import { alertLook } from '../src/lib/alerts';

describe('alertLook', () => {
  test('each alert opens its own screen', () => {
    expect(alertLook('overdue').screen).toBe('/purchases/[id]');
    expect(alertLook('invoice_due').screen).toBe('/invoices/[id]');
    expect(alertLook('claim_ready').screen).toBe('/claims/[id]');
    expect(alertLook('low_stock').screen).toBe('/inventory/[id]');
    expect(alertLook('order_unpaid').screen).toBe('/orders/[id]');
  });
  test('overdue money is red, a claim that is back is green', () => {
    expect(alertLook('invoice_overdue').tone).toBe('danger');
    expect(alertLook('claim_ready').tone).toBe('ok');
    expect(alertLook('due_soon').tone).toBe('warn');
  });
  test('an unknown kind still shows, and opens nothing', () => {
    expect(alertLook('something_new')).toMatchObject({ screen: null, tone: 'info' });
  });
});
