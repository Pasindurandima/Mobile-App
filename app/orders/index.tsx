import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate } from '../../src/lib/dates';
import { inventoryError, ORDER_BADGE, OnlineOrder, OrderStatus, PAYMENT_TYPES, PaymentType, waitingPayout } from '../../src/lib/inventory';
import { formatMoney, fromCents } from '../../src/lib/money';
import { canWrite } from '../../src/lib/types';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Badge, Chips, Empty, IconBubble, ListItem, Money, Muted, QueryState } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

type Filter = 'all' | 'unpaid' | OrderStatus;
type Kind = 'all' | PaymentType;

/** Orders sent to buyers: Daraz, cash on delivery, and paid before delivery. */
export default function Orders() {
  const router = useRouter();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [kind, setKind] = useState<Kind>('all');
  const list = useQuery({
    queryKey: ['online-orders', bid],
    queryFn: async () => unwrap(await supabase.from('online_orders').select('*').eq('business_id', bid).order('order_date', { ascending: false }).order('created_at', { ascending: false })) as unknown as OnlineOrder[],
  });
  const all = (list.data ?? []).filter((o) => kind === 'all' || o.payment_type === kind);
  const wait = waitingPayout(all);
  const unpaid = (o: OnlineOrder) => !o.payout_on && o.status !== 'returned' && o.status !== 'cancelled';
  const inFilter = (o: OnlineOrder, f: Filter) => f === 'all' || (f === 'unpaid' ? unpaid(o) : o.status === f);
  const q = search.trim().toLowerCase();
  const shown = all.filter((o) => inFilter(o, filter) && (!q || o.order_number.toLowerCase().includes(q) || (o.customer_name ?? '').toLowerCase().includes(q) || (o.tracking_number ?? '').toLowerCase().includes(q) || (o.customer_phone ?? '').includes(q)));
  const option = (value: Filter, label: string) => ({ value, label, count: all.filter((o) => inFilter(o, value)).length });

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={shown} keyExtractor={(o) => o.id} keyboardShouldPersistTaps="handled"
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Money still to come" value={list.data ? formatMoney(fromCents(wait.cents), currency) : list.error ? '-' : null}
            note={list.data ? `${wait.count} order${wait.count === 1 ? '' : 's'} not paid yet` : undefined}
            action={canWrite(role) && 'New order'} onAction={() => router.push('/orders/form')} />
          <SearchBar value={search} onChange={setSearch} placeholder="Order, buyer, phone or tracking" />
          <Chips value={kind} onChange={setKind} options={[{ value: 'all' as const, label: 'All types' }, ...PAYMENT_TYPES]} />
          <Chips value={filter} onChange={setFilter} options={[option('all', 'All'), option('pending', 'To send'), option('shipped', 'Shipped'), option('unpaid', 'Not paid'),
            option('delivered', 'Delivered'), option('returned', 'Returned'), option('cancelled', 'Cancelled')]} />
          <QueryState isLoading={list.isLoading} error={list.error ? new Error(inventoryError((list.error as Error).message)) : null} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="cart-outline" title={all.length ? 'No matches' : 'No online orders yet'}
          text={all.length ? 'Try a different search or filter.' : 'Add Daraz, cash on delivery and paid-first orders here. Their items are taken from your stock.'}
          action={!all.length && canWrite(role) ? 'New order' : undefined} onAction={() => router.push('/orders/form')} />
      )}
      renderItem={({ item: o }) => {
        const badge = ORDER_BADGE[o.status];
        return (
          <ListItem title={o.payment_type === 'platform' ? `${o.channel} ${o.order_number}` : o.customer_name || o.order_number} subtitle={`${formatDate(o.order_date)} · ${o.payment_type === 'cod' ? 'Cash on delivery' : o.payment_type === 'prepaid' ? 'Paid first' : o.channel}${o.customer_name ? ` · ${o.customer_name}` : ''}`}
            left={<IconBubble icon="cart-outline" tone={badge.tone} size={46} />}
            meta={o.payout_on ? <Muted>Money received {formatDate(o.payout_on)}</Muted> : o.tracking_number ? <Muted numberOfLines={1}>{o.courier ? `${o.courier} · ` : ''}{o.tracking_number}</Muted> : null}
            right={<><Money>{formatMoney(o.total_amount, currency)}</Money><View style={{ marginTop: 4 }}><Badge text={badge.text} tone={badge.tone} /></View></>}
            onPress={() => router.push({ pathname: '/orders/[id]', params: { id: o.id } })} />
        );
      }}
    />
  );
}
