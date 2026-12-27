import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate } from '../../src/lib/dates';
import { formatMoney, fromCents, toCents } from '../../src/lib/money';
import { returnError, SalesReturn } from '../../src/lib/returns';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Badge, Empty, IconBubble, ListItem, Muted, QueryState, Screen } from '../../src/components/ui';

/** Every customer return, newest first. New returns start from an invoice. */
export default function Returns() {
  const router = useRouter();
  const { business, currency } = useBusiness();
  const bid = business?.id ?? '';
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['returns', bid],
    queryFn: async () => {
      const { data, error } = await supabase.from('sales_returns').select('*, sales_return_items(product_name, quantity, restock), invoices(invoice_number), customers(customer_name, phone)')
        .eq('business_id', bid).order('return_date', { ascending: false }).order('created_at', { ascending: false });
      if (error) throw new Error(returnError(error.message));
      return data as unknown as SalesReturn[];
    },
  });
  const q = search.trim().toLowerCase();
  const shown = useMemo(() => (list.data ?? []).filter((r) => !q || [r.return_number, r.invoices?.invoice_number, r.customers?.customer_name, ...(r.sales_return_items ?? []).map((i) => i.product_name)]
    .some((v) => v?.toLowerCase().includes(q))), [list.data, q]);
  const refunded = (list.data ?? []).filter((r) => r.status === 'done').reduce((n, r) => n + toCents(r.refund_amount), 0);

  return (
    <Screen hero={<ListHero label="Customer returns" value={formatMoney(fromCents(refunded), currency)} note="Paid back in total. To record a return, open the invoice and tap Return items." />}>
      <SearchBar value={search} onChange={setSearch} placeholder="Customer, invoice, product or RET number" />
      <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>
        {shown.length ? (
          <View>
            {shown.map((r) => (
              <ListItem key={r.id} onPress={() => router.push({ pathname: '/returns/[id]', params: { id: r.id } })}
                left={<IconBubble icon="arrow-undo-outline" tone={r.status === 'void' ? 'muted' : 'danger'} size={44} />}
                title={`${r.return_number} · ${r.customers?.customer_name ?? 'Customer'}`}
                subtitle={`${formatDate(r.return_date)} · ${r.invoices?.invoice_number ?? ''} · ${(r.sales_return_items ?? []).map((i) => `${i.quantity} × ${i.product_name}`).join(', ')}`}
                right={r.status === 'void' ? <Badge text="Void" tone="muted" /> : <Muted>{formatMoney(r.value_amount, currency)}</Muted>} />
            ))}
          </View>
        ) : <Empty icon="arrow-undo-outline" title={q ? 'Nothing found' : 'No returns yet'} text={q ? 'Try another word.' : 'When a customer brings items back, open their invoice and tap Return items.'} />}
      </QueryState>
    </Screen>
  );
}
