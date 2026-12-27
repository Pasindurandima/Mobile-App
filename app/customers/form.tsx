import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { canWrite, Customer } from '../../src/lib/types';
import { floatingCard } from '../../src/components/AuthShell';
import { PageHero } from '../../src/components/heroes';
import { radii, space } from '../../src/theme';
import { Button, Field, Muted, QueryState, Screen } from '../../src/components/ui';
import { showAlert } from '../../src/lib/alert';
import { useToast } from '../../src/components/toast';


const schema = z.object({
  customer_name: z.string().trim().min(2, 'Enter the customer name'),
  phone: z.string().trim().regex(/^[0-9+\-\s]{0,20}$/, 'Phone may contain digits, +, - and spaces only'),
  email: z.string().trim().refine((v) => v === '' || /^\S+@\S+\.\S+$/.test(v), 'Enter a valid email or leave empty'),
});

export default function CustomerForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role } = useBusiness();
  const bid = business?.id ?? '';
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const existing = useQuery({ queryKey: ['customer', id], enabled: !!id, queryFn: async () => unwrap(await supabase.from('customers').select('*').eq('id', id!).single()) as unknown as Customer });
  useEffect(() => {
    const c = existing.data;
    if (c) { setName(c.customer_name); setPhone(c.phone ?? ''); setEmail(c.email ?? ''); setAddress(c.address ?? ''); setNotes(c.notes ?? ''); }
  }, [existing.data]);

  const save = useMutation({
    mutationFn: async () => {
      const r = schema.safeParse({ customer_name: name, phone, email });
      if (!r.success) { setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]))); throw new Error('validation'); }
      setErrors({});
      const row = { customer_name: r.data.customer_name, phone: r.data.phone || null, email: r.data.email || null, address: address.trim() || null, notes: notes.trim() || null };
      if (id) unwrap(await supabase.from('customers').update(row).eq('id', id).select().single());
      else unwrap(await supabase.from('customers').insert({ ...row, business_id: bid }).select().single());
    },
    onSuccess: async () => { await qc.invalidateQueries(); toast.show(id ? 'Customer updated' : 'Customer added'); router.back(); },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not save', e.message); },
  });

  if (!canWrite(role)) return <Screen><Muted>Your role cannot edit customers.</Muted></Screen>;
  return (
    <Screen hero={<PageHero icon="person-outline" title={id ? 'Edit customer' : 'New customer'} text="Someone you sell to" />}>
      <QueryState isLoading={!!id && existing.isLoading} error={existing.error}>
        <View style={[floatingCard, { marginBottom: space.lg }]}>
        <Field label="Customer name" icon="person-outline" placeholder="Person or company" value={name} onChangeText={setName} error={errors.customer_name} />
        <Field label="Telephone (optional)" icon="call-outline" placeholder="077 123 4567" value={phone} onChangeText={setPhone} keyboardType="phone-pad" error={errors.phone} />
        <Field label="Email (optional)" icon="mail-outline" placeholder="name@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" error={errors.email} />
        <Field label="Address (optional)" icon="location-outline" placeholder="Shown on invoices and quotations" value={address} onChangeText={setAddress} multiline />
        <Field label="Notes (optional)" icon="create-outline" placeholder="Anything to remember" value={notes} onChangeText={setNotes} multiline />
        <Button title={id ? 'Save changes' : 'Add customer'} icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} style={{ marginTop: 8, marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
        </View>
      </QueryState>
    </Screen>
  );
}
