import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatMoney, fromCents, toCents } from '../../src/lib/money';
import { canWrite, ShopBalance } from '../../src/lib/types';
import { useContact } from '../../src/lib/useContact';
import { ListHero, PillAction, SearchBar } from '../../src/components/heroes';
import { Avatar, Badge, Chips, Empty, ListItem, Money, Muted, QueryState } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

export default function Suppliers() {
  const router = useRouter();
  const contact = useContact();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<'active' | 'owing' | 'all'>('active');
  const list = useQuery({
    queryKey: ['shop-balances-all', bid],
    queryFn: async () => unwrap(await supabase.from('shop_balances').select('*').eq('business_id', bid).order('shop_name')) as unknown as ShopBalance[],
  });
  const q = search.trim().toLowerCase();
  const all = list.data ?? [];
  const filtered = all.filter((s) =>
    (show === 'all' || (show === 'active' ? s.is_active : Number(s.outstanding) > 0)) &&
    (s.shop_name.toLowerCase().includes(q) || (s.phone ?? '').includes(q)));
  const owed = all.reduce((sum, s) => sum + toCents(s.outstanding), 0);
  const owingCount = all.filter((s) => Number(s.outstanding) > 0).length;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={filtered} keyExtractor={(s) => s.shop_id}
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Total owed" value={list.data ? formatMoney(fromCents(owed), currency) : null}
            note={list.data ? (owingCount ? `${owingCount} supplier${owingCount === 1 ? '' : 's'} to pay` : 'Everything is settled') : undefined}
            action={canWrite(role) && 'Add supplier'} onAction={() => router.push('/shops/form')} />
          <SearchBar value={search} onChange={setSearch} placeholder="Name or phone" />
          <Chips value={show} onChange={setShow} options={[
            { value: 'active', label: 'Active', count: all.filter((s) => s.is_active).length },
            { value: 'owing', label: 'Owing', count: owingCount },
            { value: 'all', label: 'All', count: all.length },
          ]} />
          <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="storefront-outline" title={all.length ? 'No matches' : 'No suppliers yet'}
          text={all.length ? 'Try a different search or filter.' : 'Add the shops you buy from on credit.'}
          action={!all.length && canWrite(role) ? 'Add supplier' : undefined} onAction={() => router.push('/shops/form')} />
      )}
      renderItem={({ item: s }) => {
        const owing = Number(s.outstanding) > 0;
        return (
          <ListItem
            title={s.shop_name} subtitle={s.phone ?? 'No phone saved'}
            left={<Avatar name={s.shop_name} size={46} />}
            meta={!s.is_active ? <View style={{ marginTop: 4 }}><Badge text="Inactive" tone="muted" /></View> : null}
            right={owing
              ? <><Muted>Owing</Muted><Money color={colors.danger}>{formatMoney(s.outstanding, currency)}</Money></>
              : <Badge text="Settled" tone="ok" icon="checkmark-circle" />}
            footer={s.phone || (owing && canWrite(role)) ? (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                {s.phone ? <PillAction icon="call" label="Call" tone="info" accessibilityLabel={`Call ${s.shop_name}`} onPress={() => contact.call(s.phone)} /> : null}
                {s.phone ? <PillAction icon="logo-whatsapp" label="WhatsApp" tone="ok" accessibilityLabel={`WhatsApp ${s.shop_name}`} onPress={() => contact.whatsApp(s.phone)} /> : null}
                {owing && canWrite(role) ? (
                  <PillAction icon="cash" label="Pay" tone="accent" accessibilityLabel={`Pay ${s.shop_name}`}
                    onPress={() => router.push({ pathname: '/payments/new', params: { shopId: s.shop_id } })} />
                ) : null}
              </View>
            ) : null}
            onPress={() => router.push({ pathname: '/shops/[id]', params: { id: s.shop_id } })}
          />
        );
      }}
    />
  );
}
