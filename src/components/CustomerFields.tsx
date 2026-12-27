import React from 'react';
import { View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { matchCustomer, suggestCustomers } from '../lib/customers';
import type { Customer } from '../lib/types';
import { colors, radii } from '../theme';
import { SuggestField } from './SuggestField';
import { Field, T } from './ui';

export interface CustomerDraft { id: string | null; name: string; phone: string }
export const draftOf = (c: Pick<Customer, 'id' | 'customer_name' | 'phone'>): CustomerDraft => ({ id: c.id, name: c.customer_name, phone: c.phone ?? '' });

/** Customer name and phone. Pick an existing customer, or type a new one: it is added when the document is saved. */
export function CustomerFields({ value, onChange, customers, errors }: {
  value: CustomerDraft; onChange: (v: CustomerDraft) => void; customers: Customer[]; errors: Record<string, string>;
}) {
  const found = suggestCustomers(customers, value.name);
  const match = value.id ? 'existing' : value.name.trim().length < 2 ? null : matchCustomer(customers, value.name, value.phone).kind;
  return (
    <>
      <SuggestField label="Customer name" icon="person-outline" placeholder="Type a name or phone number" value={value.name} error={errors.customer}
        onChangeText={(name) => onChange({ ...value, id: null, name })}
        suggestions={found.map((c) => ({ key: c.id, label: c.customer_name, right: c.phone ?? undefined }))}
        onSelect={(key) => { const c = found.find((x) => x.id === key); if (c) onChange(draftOf(c)); }} />
      <Field label="Customer phone (optional)" icon="call-outline" placeholder="077 123 4567" value={value.phone} error={errors.phone} keyboardType="phone-pad"
        onChangeText={(phone) => onChange({ ...value, id: null, phone })} />
      {match === 'existing' || match === 'new' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: match === 'new' ? colors.accentLight : colors.okBg, borderRadius: radii.pill, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 14 }}>
          <Ionicons name={match === 'new' ? 'person-add' : 'checkmark-circle'} size={14} color={match === 'new' ? colors.accentDark : '#15803D'} />
          <T v="small" color={match === 'new' ? colors.accentDark : '#15803D'} style={{ marginLeft: 6 }}>{match === 'new' ? 'New customer, will be added for you' : 'Saved customer'}</T>
        </View>
      ) : null}
    </>
  );
}
