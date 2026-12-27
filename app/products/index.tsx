import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatMoney } from '../../src/lib/money';
import { matchesProduct } from '../../src/lib/products';
import { canWrite } from '../../src/lib/types';
import { formatQty, stockByName } from '../../src/lib/inventory';
import { useStock } from '../../src/lib/useStock';
import { useProducts } from '../../src/lib/useProducts';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Empty, IconBubble, ListItem, Muted, QueryState, Segmented, T } from '../../src/components/ui';
import { colors, radii, space } from '../../src/theme';

function PriceCell({ label, value }: { label: string; value: string }) {
  return <View style={{ flex: 1, paddingHorizontal: 12 }}><Muted>{label}</Muted><T v="bodyStrong" numberOfLines={1}>{value}</T></View>;
}

export default function Products() {
  const router = useRouter();
  const { business, role, currency } = useBusiness();
  const write = canWrite(role);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<'active' | 'inactive'>('active');
  const list = useProducts(business?.id ?? '');
  const stockList = useStock(business?.id ?? '').data;
  const stock = stockByName(stockList ?? []);
  const group = (list.data ?? []).filter((p) => p.is_active === (show === 'active'));
  const filtered = group.filter((p) => matchesProduct(p.product_name, search.trim()));
  const price = (v: number | null) => (v === null ? 'Not set' : formatMoney(v, currency));

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={filtered} keyExtractor={(p) => p.id} keyboardShouldPersistTaps="handled"
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Active products" value={list.data ? String(list.data.filter((p) => p.is_active).length) : null} note="Suggested while you type"
            action={write && 'Add product'} onAction={() => router.push('/products/form')} />
          <SearchBar value={search} onChange={setSearch} placeholder="Product name" />
          <Segmented value={show} onChange={setShow} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
          <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : group.length ? (
        <Empty icon="search-outline" title="No matches" text="Try a different name." />
      ) : show === 'inactive' ? (
        <Empty icon="cube-outline" text="No inactive products." />
      ) : (
        <Empty icon="cube-outline" title="No products yet" text="Products are added for you when you save a purchase or a quotation. You can also add them here." />
      )}
      renderItem={({ item: p }) => (
        <ListItem title={p.product_name} subtitle={[p.unit ? `Sold by ${p.unit}` : null, stock.get(p.product_name.trim().toLowerCase()) ? `${formatQty(stock.get(p.product_name.trim().toLowerCase())!.in_stock)} in stock` : null].filter(Boolean).join(' · ') || 'No unit'} left={<IconBubble icon="cube-outline" tone={p.is_active ? 'accent' : 'muted'} size={46} />}
          footer={
            <View style={{ flexDirection: 'row', marginTop: 12, borderRadius: radii.md, backgroundColor: colors.bg, paddingVertical: 10 }}>
              <PriceCell label="Cost" value={price(p.cost_price)} />
              <View style={{ width: 1, backgroundColor: colors.border }} />
              <PriceCell label="Selling" value={price(p.selling_price)} />
            </View>
          }
          onPress={write ? () => router.push({ pathname: '/products/form', params: { id: p.id } }) : undefined} />
      )}
    />
  );
}
