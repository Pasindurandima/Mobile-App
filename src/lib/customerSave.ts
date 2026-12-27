import type { CustomerDraft } from '../components/CustomerFields';
import { matchCustomer } from './customers';
import { supabase, unwrap } from './supabase';
import type { Customer } from './types';

/** The id of the typed customer. A new one is added first; a known one gets the phone if it had none. */
export async function ensureCustomer(businessId: string, customers: Customer[], draft: CustomerDraft): Promise<string> {
  if (draft.id) return draft.id;
  const match = matchCustomer(customers, draft.name, draft.phone);
  const phone = draft.phone.trim() || null;
  if (match.kind === 'existing') {
    if (phone && !match.customer.phone) unwrap(await supabase.from('customers').update({ phone }).eq('id', match.customer.id).select().single());
    return match.customer.id;
  }
  const added = unwrap(await supabase.from('customers').insert({ business_id: businessId, customer_name: draft.name.trim(), phone }).select().single()) as unknown as Customer;
  return added.id;
}
