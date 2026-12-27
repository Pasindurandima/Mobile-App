import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatQty, inventoryError, STOCK_BADGE, StockState, stockState, stockValueCents } from '../../src/lib/inventory';
import { formatMoney, fromCents } from '../../src/lib/money';
import { matchesProduct } from '../../src/lib/products';
import { canWrite } from '../../src/lib/types';
import { useStock } from '../../src/lib/useStock';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Badge, Chips, Empty, IconBubble, ListItem, Muted, QueryState, T, Tone } from '../../src/components/ui';
import { colors, fonts, space } from '../../src/theme';

type Filter = 'all' | 'low' | 'out';
const QTY_COLOR: Record<StockState, string> = { none: colors.muted, out: colors.danger, low: colors.warn, ok: colors.text };
const ICON_TONE: Record<StockState, Tone> = { none: 'muted', out: 'danger', low: 'warn', ok: 'ok' };

/** Every active product with what is on the shelf now. */
export default function Inventory() {
  const router = useRouter();
  const params = useLocalSearchParams<{ show?: string }>();
  const { business, currency, role } = useBusiness();
  const stock = useStock(business?.id ?? '');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>(params.show === 'low' ? 'low' : 'all');

  const active = (stock.data ?? []).filter((p) => p.is_active);
  const states = new Map(active.map((p) => [p.product_id, stockState(p)]));
  const low = active.filter((p) => states.get(p.product_id) === 'low').length;
  const out = active.filter((p) => states.get(p.product_id) === 'out').length;
  const shown = active
    .filter((p) => filter === 'all' || (filter === 'low' ? states.get(p.product_id) === 'low' || states.get(p.product_id) === 'out' : states.get(p.product_id) === 'out'))
    .filter((p) => matchesProduct(p.product_name, search.trim()));

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={shown} keyExtractor={(p) => p.product_id} keyboardShouldPersistTaps="handled"
      refreshing={stock.isRefetching} onRefresh={() => stock.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Stock value at cost" value={stock.data ? formatMoney(fromCents(stockValueCents(active)), currency) : stock.error ? '-' : null}
            note={stock.data ? (low || out ? `${low} low, ${out} out of stock` : `${active.length} products`) : undefined}
            action={canWrite(role) && 'New order'} onAction={() => router.push('/orders/form')} />
          {canWrite(role) ? <ListItem title="Count by scanning" subtitle="Scan the shelf, then save the counts" left={<IconBubble icon="scan-outline" tone="primary" size={44} />} onPress={() => router.push('/inventory/count')} /> : null}
          <ListItem title="Orders and deliveries" subtitle="Daraz, cash on delivery, paid first" left={<IconBubble icon="cart-outline" tone="accent" size={44} />} onPress={() => router.push('/orders')} />
          <SearchBar value={search} onChange={setSearch} placeholder="Product name" />
          <Chips value={filter} onChange={setFilter} options={[
            { value: 'all', label: 'All', count: active.length }, { value: 'low', label: 'Needs buying', count: low + out }, { value: 'out', label: 'Out of stock', count: out }]} />
          <QueryState isLoading={stock.isLoading} error={stock.error ? new Error(inventoryError((stock.error as Error).message)) : null} skeleton onRetry={() => stock.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={stock.isLoading || stock.error ? undefined : (
        <Empty icon="cube-outline" title={active.length ? 'Nothing here' : 'No products yet'}
          text={active.length ? 'No products match this search or filter.' : 'Products appear here when you record a purchase. You can also add them under More > Products.'} />
      )}
      renderItem={({ item: p }) => {
        const state = states.get(p.product_id)!;
        return (
          <ListItem title={p.product_name} left={<IconBubble icon="cube-outline" tone={ICON_TONE[state]} size={46} />}
            subtitle={p.cost_price && Number(p.in_stock) > 0 ? `Worth ${formatMoney(fromCents(stockValueCents([p])), currency)}` : p.unit ? `Counted in ${p.unit}` : null}
            meta={state === 'low' || state === 'out' ? <View style={{ marginTop: 4 }}><Badge text={STOCK_BADGE[state].text} tone={STOCK_BADGE[state].tone} /></View> : null}
            right={state === 'none' ? <Muted>Not tracked</Muted> : <>
              <T style={{ fontFamily: fonts.heavy, fontSize: 22, lineHeight: 28, color: QTY_COLOR[state], fontVariant: ['tabular-nums'] }}>{formatQty(p.in_stock)}</T>
              <Muted>{p.unit ?? 'in stock'}</Muted>
            </>}
            onPress={() => router.push({ pathname: '/inventory/[id]', params: { id: p.product_id } })} />
        );
      }}
    />
  );
}
