import React, { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatMoney, fromCents, toCents } from '../../src/lib/money';
import { formatDate, isValidISODate } from '../../src/lib/dates';
import { PAYMENT_STATE_BADGE, paymentState } from '../../src/lib/labels';
import { canWrite, PurchaseBalance, Shop } from '../../src/lib/types';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Badge, Button, Card, DateField, Empty, IconBubble, ListItem, Money, Muted, Picker, QueryState, Row, T } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

export default function Purchases() {
  const router = useRouter();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const [shopId, setShopId] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const shops = useQuery({ queryKey: ['shops', bid], queryFn: async () => unwrap(await supabase.from('shops').select('*').eq('business_id', bid).order('shop_name')) as unknown as Shop[] });
  const list = useQuery({
    queryKey: ['purchase-balances', bid],
    queryFn: async () =>
      unwrap(await supabase.from('purchase_balances').select('*').eq('business_id', bid).order('purchase_date', { ascending: false }).order('created_at', { ascending: false })) as unknown as PurchaseBalance[],
  });
  const names = useMemo(() => new Map((shops.data ?? []).map((s) => [s.id, s.shop_name])), [shops.data]);

  const unpaid = (list.data ?? []).filter((p) => toCents(p.outstanding) > 0);
  const toPay = unpaid.reduce((sum, p) => sum + toCents(p.outstanding), 0);
  const q = search.trim().toLowerCase();
  const filtered = (list.data ?? []).filter((p) =>
    (!q || p.invoice_number.toLowerCase().includes(q) || (names.get(p.shop_id) ?? '').toLowerCase().includes(q)) &&
    (!shopId || p.shop_id === shopId) &&
    (!isValidISODate(from) || p.purchase_date >= from) &&
    (!isValidISODate(to) || p.purchase_date <= to));
  const activeFilters = (shopId ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0);

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={filtered} keyExtractor={(p) => p.purchase_id}
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Still to pay" value={list.data ? formatMoney(fromCents(toPay), currency) : null}
            note={list.data ? (unpaid.length ? `${unpaid.length} unpaid invoice${unpaid.length === 1 ? '' : 's'}` : 'All invoices are paid') : undefined}
            action={canWrite(role) && 'New purchase'} onAction={() => router.push('/purchases/new')} />
          <SearchBar value={search} onChange={setSearch} placeholder="Invoice or supplier" onFilter={() => setShowFilters((v) => !v)} filters={activeFilters} />
          {showFilters ? (
            <Card>
              <Picker label="Supplier" icon="storefront-outline" value={shopId} onChange={(v) => setShopId(v || null)}
                options={[{ value: '', label: 'All suppliers' }, ...(shops.data ?? []).map((s) => ({ value: s.id, label: s.shop_name }))]} />
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1, marginRight: 8 }}><DateField label="From" value={from} onChange={setFrom} optional /></View>
                <View style={{ flex: 1 }}><DateField label="To" value={to} onChange={setTo} optional /></View>
              </Row>
              {activeFilters ? <Button title="Clear filters" kind="ghost" compact onPress={() => { setShopId(null); setFrom(''); setTo(''); }} /> : null}
            </Card>
          ) : null}
          <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="receipt-outline" title={activeFilters || q ? 'No matches' : 'No purchases yet'}
          text={activeFilters || q ? 'No purchases match your search or filters.' : 'Record a credit purchase from a supplier to start tracking what you owe.'}
          action={!activeFilters && !q && canWrite(role) ? 'New purchase' : undefined} onAction={() => router.push('/purchases/new')} />
      )}
      renderItem={({ item: p }) => {
        const state = paymentState(p);
        const st = PAYMENT_STATE_BADGE[state];
        const paid = Math.min(100, Math.round((toCents(p.paid_amount) / Math.max(1, toCents(p.total_amount))) * 100));
        return (
          <ListItem
            title={names.get(p.shop_id) ?? 'Supplier'}
            subtitle={`#${p.invoice_number}`}
            meta={<T v="tiny" color={colors.muted} style={{ marginTop: 2 }}>{p.due_date ? `Due ${formatDate(p.due_date)}` : `Bought ${formatDate(p.purchase_date)}`}</T>}
            left={<IconBubble icon={state === 'paid' ? 'checkmark-done' : 'receipt-outline'} tone={state === 'paid' ? 'ok' : 'primary'} size={46} />}
            right={<>
              <Money>{formatMoney(p.total_amount, currency)}</Money>
              <View style={{ marginTop: 4 }}><Badge text={st.text} tone={st.tone} /></View>
            </>}
            footer={state === 'partial' ? (
              <View style={{ marginTop: 12 }} accessibilityLabel={`${paid}% paid`}>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}>
                  <View style={{ width: `${paid}%`, height: 6, borderRadius: 3, backgroundColor: colors.ok }} />
                </View>
                <Row style={{ marginTop: 6 }}><Muted>{paid}% paid</Muted><Muted>Owing <T v="smallStrong" color={colors.danger}>{formatMoney(p.outstanding, currency)}</T></Muted></Row>
              </View>
            ) : null}
            onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: p.purchase_id } })}
          />
        );
      }}
    />
  );
}
