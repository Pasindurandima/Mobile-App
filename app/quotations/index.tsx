import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate } from '../../src/lib/dates';
import { formatMoney } from '../../src/lib/money';
import { canWrite, Quotation, QuotationStatus, statusTone } from '../../src/lib/types';
import { ListHero } from '../../src/components/heroes';
import { Badge, Card, Chips, Empty, IconBubble, ListItem, Money, QueryState } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function Quotations() {
  const router = useRouter();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const [filter, setFilter] = useState<'all' | QuotationStatus>('all');
  const list = useQuery({
    queryKey: ['quotations', bid],
    queryFn: async () => unwrap(await supabase.from('quotations').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Quotation[],
  });
  const all = list.data ?? [];
  const filtered = all.filter((q) => filter === 'all' || q.status === filter);
  const count = (s: QuotationStatus) => all.filter((q) => q.status === s).length;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={filtered} keyExtractor={(q) => q.id}
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Total quotations" value={list.data ? String(all.length) : null} note={list.data ? `${count('sent')} waiting for an answer` : undefined}
            action={canWrite(role) && 'New quotation'} onAction={() => router.push('/quotations/form')} />
          <Card style={{ borderRadius: 18, padding: 12, marginBottom: space.lg }}><Chips style={{ marginBottom: 0 }} value={filter} onChange={setFilter} options={[
            { value: 'all', label: 'All', count: all.length }, { value: 'draft', label: 'Draft', count: count('draft') },
            { value: 'sent', label: 'Sent', count: count('sent') }, { value: 'accepted', label: 'Accepted', count: count('accepted') },
            { value: 'rejected', label: 'Rejected', count: count('rejected') }, { value: 'expired', label: 'Expired', count: count('expired') }]} /></Card>
          <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="document-text-outline" title={all.length ? 'Nothing here' : 'No quotations yet'}
          text={all.length ? 'No quotations with this status.' : 'Create a price quotation and share it with a customer as a PDF.'}
          action={!all.length && canWrite(role) ? 'New quotation' : undefined} onAction={() => router.push('/quotations/form')} />
      )}
      renderItem={({ item: q }) => (
        <ListItem title={q.quotation_number} subtitle={`${q.customers?.customer_name ?? ''} · valid until ${formatDate(q.valid_until)}`}
          left={<IconBubble icon="document-text-outline" tone="info" />}
          right={<><Money>{formatMoney(q.total_amount, currency)}</Money><View style={{ marginTop: 4 }}><Badge text={cap(q.status)} tone={statusTone(q.status)} /></View></>}
          onPress={() => router.push({ pathname: '/quotations/[id]', params: { id: q.id } })} />
      )}
    />
  );
}
