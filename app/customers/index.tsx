import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { owedCents } from '../../src/lib/invoices';
import { formatMoney, fromCents } from '../../src/lib/money';
import { canWrite, Customer, Invoice } from '../../src/lib/types';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Avatar, Empty, ListItem, Money, Muted, QueryState } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

export default function Customers() {
  const router = useRouter();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['customers', bid],
    queryFn: async () => unwrap(await supabase.from('customers').select('*').eq('business_id', bid).order('customer_name')) as unknown as Customer[],
  });
  const q = search.trim().toLowerCase();
  const all = list.data ?? [];
  const filtered = all.filter((c) => c.customer_name.toLowerCase().includes(q) || (c.phone ?? '').includes(q));
  // Shown only when invoices are set up (migration 007).
  const invoices = useQuery({
    queryKey: ['invoices', bid],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Invoice[],
  });
  const owing = new Map<string, number>();
  for (const i of invoices.data ?? []) if (owedCents(i) > 0) owing.set(i.customer_id, (owing.get(i.customer_id) ?? 0) + owedCents(i));
  const total = [...owing.values()].reduce((a, b) => a + b, 0);

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={filtered} keyExtractor={(c) => c.id}
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label={invoices.data ? 'Customers owe you' : 'Total customers'} value={!list.data ? null : invoices.data ? formatMoney(fromCents(total), currency) : String(all.length)}
            note={list.data ? `${all.length} customer${all.length === 1 ? '' : 's'}${owing.size ? `, ${owing.size} with credit` : ''}` : undefined}
            action={canWrite(role) && 'Add customer'} onAction={() => router.push('/customers/form')} />
          <SearchBar value={search} onChange={setSearch} placeholder="Name or phone" />
          <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="people-outline" title={all.length ? 'No matches' : 'No customers yet'}
          text={all.length ? 'Try a different name or phone number.' : 'Customers are added for you when you make an invoice. You can also add them here.'}
          action={!all.length && canWrite(role) ? 'Add customer' : undefined} onAction={() => router.push('/customers/form')} />
      )}
      renderItem={({ item: c }) => (
        <ListItem title={c.customer_name} subtitle={c.phone || c.email || 'No contact details'}
          meta={c.phone && c.email ? <Muted numberOfLines={1}>{c.email}</Muted> : null}
          left={<Avatar name={c.customer_name} size={46} />}
          right={owing.get(c.id) ? <><Muted>Owes</Muted><Money color={colors.danger}>{formatMoney(fromCents(owing.get(c.id)!), currency)}</Money></> : undefined}
          onPress={() => router.push({ pathname: '/customers/[id]', params: { id: c.id } })} />
      )}
    />
  );
}
