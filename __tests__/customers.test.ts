import { matchCustomer, suggestCustomers } from '../src/lib/customers';
import { whatsAppUrl } from '../src/lib/phone';
import type { Customer } from '../src/lib/types';

const c = (id: string, customer_name: string, phone: string | null = null): Customer => ({ id, business_id: 'b', customer_name, phone, email: null, address: null, notes: null });

describe('matchCustomer', () => {
  const kamal = c('1', 'Kamal Perera', '0771234567');
  const result = (list: Customer[], name: string, phone = '') => { const m = matchCustomer(list, name, phone); return m.kind === 'existing' ? m.customer.id : m.kind; };
  test('same name is the same customer, ignoring case and spaces', () => expect(result([kamal], '  kamal   PERERA ')).toBe('1'));
  test('the phone number may be written in another way', () => expect(result([kamal], 'Kamal Perera', '+94 77 123 4567')).toBe('1'));
  test('same name with another phone number is a new customer', () => expect(result([kamal], 'Kamal Perera', '0719999999')).toBe('new'));
  test('an unknown name is a new customer', () => expect(result([kamal], 'Nimal')).toBe('new'));
  test('a saved customer without a phone number is used, so the number can be added', () => expect(result([c('2', 'Nimal')], 'nimal', '0711111111')).toBe('2'));
  test('two customers with the same name: the user must choose, or give the phone number', () => {
    const list = [kamal, c('3', 'Kamal Perera', '0712222222')];
    expect(result(list, 'Kamal Perera')).toBe('choose');
    expect(result(list, 'Kamal Perera', '0712222222')).toBe('3');
  });
});

test('suggestCustomers finds by name or phone, names starting with the text first', () => {
  const list = [c('1', 'Sunil Kamal'), c('2', 'Kamal', '0771234567'), c('3', 'Nimal', '0719999999')];
  expect(suggestCustomers(list, 'kam').map((x) => x.id)).toEqual(['2', '1']);
  expect(suggestCustomers(list, '999').map((x) => x.id)).toEqual(['3']);
  expect(suggestCustomers(list, ' ')).toEqual([]);
});

test('WhatsApp link can carry a message', () => {
  expect(whatsAppUrl('+94771234567')).toBe('https://wa.me/94771234567');
  expect(whatsAppUrl('+94771234567', 'Pay LKR 5 & thanks')).toBe('https://wa.me/94771234567?text=Pay%20LKR%205%20%26%20thanks');
});
