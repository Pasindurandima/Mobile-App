import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate, localDateOf, monthStartISO } from '../../src/lib/dates';
import { formatMoney, fromCents, toCents } from '../../src/lib/money';
import { methodLabel } from '../../src/lib/labels';
import { canWrite, Payment, PaymentMethod, Shop } from '../../src/lib/types';
import { ListHero } from '../../src/components/heroes';
import { Badge, Card, Empty, IconBubble, IconName, ListItem, Money, Picker, QueryState } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

const METHOD_ICON: Record<PaymentMethod, IconName> = {
  cash: 'cash-outline', bank_transfer: 'swap-horizontal-outline', cheque: 'document-text-outline', card: 'card-outline', other: 'wallet-outline',
};

export default function Payments() {
  const router = useRouter();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const [shopId, setShopId] = useState<string | null>(null);
  const shops = useQuery({ queryKey: ['shops', bid], queryFn: async () => unwrap(await supabase.from('shops').select('*').eq('business_id', bid).order('shop_name')) as unknown as Shop[] });
  const list = useQuery({
    queryKey: ['payments', bid],
    queryFn: async () => unwrap(await supabase.from('payments').select('*, shops(shop_name)').eq('business_id', bid).order('payment_date', { ascending: false })) as unknown as Payment[],
  });
  const filtered = (list.data ?? []).filter((p) => !shopId || p.shop_id === shopId);
  // Reversed payments do not count.
  const month = (list.data ?? []).filter((p) => p.status === 'active' && localDateOf(p.payment_date) >= monthStartISO());
  const monthTotal = month.reduce((sum, p) => sum + toCents(p.amount), 0);

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={filtered} keyExtractor={(p) => p.id}
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Paid this month" value={list.data ? formatMoney(fromCents(monthTotal), currency) : null}
            note={list.data ? `${month.length} payment${month.length === 1 ? '' : 's'} this month` : undefined}
            action={canWrite(role) && 'New payment'} onAction={() => router.push('/payments/new')} />
          <Card style={{ borderRadius: 18, paddingBottom: 4, marginBottom: space.lg }}>
            <Picker label="Show payments to" icon="storefront-outline" value={shopId ?? ''} onChange={(v) => setShopId(v || null)}
              options={[{ value: '', label: 'All suppliers' }, ...(shops.data ?? []).map((s) => ({ value: s.id, label: s.shop_name }))]} />
          </Card>
          <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="wallet-outline" title="No payments yet" text="Payments you make to suppliers appear here."
          action={canWrite(role) && !shopId ? 'Record payment' : undefined} onAction={() => router.push('/payments/new')} />
      )}
      renderItem={({ item: p }) => {
        const reversed = p.status === 'reversed';
        return (
          <ListItem
            title={p.shops?.shop_name ?? 'Supplier'}
            subtitle={`${formatDate(localDateOf(p.payment_date))} · ${methodLabel(p.payment_method)}${p.reference_number ? ` · Ref ${p.reference_number}` : ''}`}
            left={<IconBubble icon={reversed ? 'arrow-undo-outline' : METHOD_ICON[p.payment_method]} tone={reversed ? 'muted' : 'ok'} size={46} />}
            right={<>
              <Money color={reversed ? colors.muted : colors.ok} style={reversed ? { textDecorationLine: 'line-through' } : undefined}>{formatMoney(p.amount, currency)}</Money>
              {reversed ? <View style={{ marginTop: 4 }}><Badge text="Reversed" tone="muted" /></View> : null}
            </>}
            onPress={() => router.push({ pathname: '/payments/[id]', params: { id: p.id } })}
          />
        );
      }}
    />
  );
}
