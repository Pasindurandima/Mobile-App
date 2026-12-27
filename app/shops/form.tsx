import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { canWrite, Shop } from '../../src/lib/types';
import { showAlert } from '../../src/lib/alert';
import { useToast } from '../../src/components/toast';
import { floatingCard } from '../../src/components/AuthShell';
import { PageHero } from '../../src/components/heroes';
import { radii } from '../../src/theme';
import { Button, Field, QueryState, Screen } from '../../src/components/ui';

const schema = z.object({
  shop_name: z.string().trim().min(2, 'Enter the supplier name'),
  phone: z.string().trim().regex(/^[0-9+\-\s]{0,20}$/, 'Phone may contain digits, +, - and spaces only'),
});

export default function ShopForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role } = useBusiness();
  const bid = business?.id ?? '';
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const existing = useQuery({
    queryKey: ['shop', id], enabled: !!id,
    queryFn: async () => unwrap(await supabase.from('shops').select('*').eq('id', id!).single()) as unknown as Shop,
  });
  useEffect(() => {
    const s = existing.data;
    if (s) { setName(s.shop_name); setPhone(s.phone ?? ''); setAddress(s.address ?? ''); setNotes(s.notes ?? ''); }
  }, [existing.data]);

  const save = useMutation({
    mutationFn: async () => {
      const r = schema.safeParse({ shop_name: name, phone });
      if (!r.success) { setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]))); throw new Error('validation'); }
      setErrors({});
      const row = { shop_name: r.data.shop_name, phone: r.data.phone || null, address: address.trim() || null, notes: notes.trim() || null };
      if (id) unwrap(await supabase.from('shops').update(row).eq('id', id).select().single());
      else unwrap(await supabase.from('shops').insert({ ...row, business_id: bid }).select().single());
    },
    onSuccess: async () => { await qc.invalidateQueries(); toast.show(id ? 'Supplier updated' : 'Supplier added'); router.back(); },
    onError: (e: Error) => {
      if (e.message === 'validation') return;
      showAlert('Could not save', e.message.includes('duplicate') ? 'A supplier with this name already exists.' : e.message);
    },
  });

  if (!canWrite(role)) return <Screen><Field label="Not allowed" value="Your role cannot edit suppliers." editable={false} /></Screen>;
  return (
    <Screen hero={<PageHero icon="storefront-outline" title={id ? 'Edit supplier' : 'New supplier'} text="A shop you buy from on credit" />}>
      <View style={floatingCard}>
      <QueryState isLoading={!!id && existing.isLoading} error={existing.error}>
        <Field label="Supplier / shop name" icon="storefront-outline" placeholder="For example Kandy Wholesale" value={name} onChangeText={setName} error={errors.shop_name} />
        <Field label="Telephone" icon="call-outline" value={phone} onChangeText={setPhone} keyboardType="phone-pad" error={errors.phone} placeholder="077 123 4567" hint="Used for the Call and WhatsApp buttons" />
        <Field label="Address (optional)" icon="location-outline" placeholder="Street and city" value={address} onChangeText={setAddress} multiline />
        <Field label="Notes (optional)" icon="create-outline" placeholder="Opening hours, contact person..." value={notes} onChangeText={setNotes} multiline />
        <Button title={id ? 'Save changes' : 'Add supplier'} icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} style={{ marginTop: 8, marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
      </QueryState>
      </View>
    </Screen>
  );
}
