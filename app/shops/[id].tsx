import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { useToast } from '../../src/components/toast';
import { confirmAction } from '../../src/lib/confirm';
import { formatDate, localDateOf } from '../../src/lib/dates';
import { methodLabel, PAYMENT_STATE_BADGE, paymentState } from '../../src/lib/labels';
import { formatMoney } from '../../src/lib/money';
import { canWrite, Payment, PurchaseBalance, Shop, ShopBalance } from '../../src/lib/types';
import { useContact } from '../../src/lib/useContact';
import { showAlert } from '../../src/lib/alert';
import {
  Avatar, Badge, Button, Card, Divider, Empty, IconAction, IconBubble, KV, ListItem, Money, Muted, QueryState, Row, Screen, SectionHeader, T,
} from '../../src/components/ui';
import { colors, space } from '../../src/theme';

export default function ShopDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const contact = useContact();
  const { currency, role } = useBusiness();

  const shop = useQuery({ queryKey: ['shop', id], queryFn: async () => unwrap(await supabase.from('shops').select('*').eq('id', id).single()) as unknown as Shop });
  const bal = useQuery({ queryKey: ['shop-balance', id], queryFn: async () => unwrap(await supabase.from('shop_balances').select('*').eq('shop_id', id).single()) as unknown as ShopBalance });
  const purchases = useQuery({
    queryKey: ['shop-purchases', id],
    queryFn: async () => unwrap(await supabase.from('purchase_balances').select('*').eq('shop_id', id).order('purchase_date', { ascending: false })) as unknown as PurchaseBalance[],
  });
  const payments = useQuery({
    queryKey: ['shop-payments', id],
    queryFn: async () => unwrap(await supabase.from('payments').select('*').eq('shop_id', id).order('payment_date', { ascending: false })) as unknown as Payment[],
  });

  const toggle = useMutation({
    mutationFn: async () => unwrap(await supabase.from('shops').update({ is_active: !shop.data?.is_active }).eq('id', id).select().single()),
    onSuccess: async () => { await qc.invalidateQueries(); toast.show('Supplier updated'); },
    onError: (e: Error) => showAlert('Error', e.message),
  });

  const s = shop.data; const b = bal.data;
  const refetchAll = () => { shop.refetch(); bal.refetch(); purchases.refetch(); payments.refetch(); };
  const onToggle = () => (s?.is_active
    ? confirmAction('Deactivate supplier?', 'You will not be able to add purchases for them. Their history and balance are kept.', 'Deactivate', () => toggle.mutate())
    : toggle.mutate());

  return (
    <Screen refreshing={bal.isRefetching} onRefresh={refetchAll}>
      <QueryState isLoading={shop.isLoading || bal.isLoading} error={shop.error || bal.error} skeleton onRetry={refetchAll}>
        {s && b ? (
          <>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Avatar name={s.shop_name} size={52} />
                <View style={{ flex: 1, marginLeft: space.md }}>
                  <T v="title">{s.shop_name}</T>
                  <Muted>{s.phone ?? 'No phone number saved'}</Muted>
                </View>
                {!s.is_active ? <Badge text="Inactive" tone="muted" /> : null}
              </View>
              {s.address ? <Muted style={{ marginTop: space.sm }}>{s.address}</Muted> : null}
              {s.notes ? <Muted style={{ marginTop: space.xs }}>{s.notes}</Muted> : null}
              <Divider style={{ marginVertical: space.md }} />
              <Row>
                <IconAction icon="call-outline" label="Call" tone="info" onPress={() => contact.call(s.phone)} />
                <IconAction icon="logo-whatsapp" label="WhatsApp" tone="ok" onPress={() => contact.whatsApp(s.phone)} />
                {canWrite(role) ? <IconAction icon="create-outline" label="Edit" tone="muted" onPress={() => router.push({ pathname: '/shops/form', params: { id } })} /> : null}
              </Row>
            </Card>

            <Card>
              <KV label="Outstanding" strong value={formatMoney(b.outstanding, currency)} color={Number(b.outstanding) > 0 ? colors.danger : colors.ok} />
              <Divider style={{ marginVertical: space.xs }} />
              <KV label="Total purchased" value={formatMoney(b.total_purchased, currency)} />
              <KV label="Paid towards invoices" value={formatMoney(b.total_allocated, currency)} />
              {Number(b.unallocated_credit) > 0 ? <KV label="Unused payment credit" value={formatMoney(b.unallocated_credit, currency)} color={colors.warn} /> : null}
            </Card>

            {canWrite(role) ? (
              <Row>
                <Button title="Record payment" kind="accent" onPress={() => router.push({ pathname: '/payments/new', params: { shopId: id } })} style={{ flex: 1, marginRight: 8, paddingHorizontal: 8 }} />
                <Button title="New purchase" onPress={() => router.push({ pathname: '/purchases/new', params: { shopId: id } })} style={{ flex: 1, paddingHorizontal: 8 }} disabled={!s.is_active} />
              </Row>
            ) : null}

            <SectionHeader title="Purchases" />
            {(purchases.data ?? []).length === 0 ? <Card><Empty icon="receipt-outline" text="No purchases from this supplier yet." /></Card> : (purchases.data ?? []).map((p) => {
              const st = PAYMENT_STATE_BADGE[paymentState(p)];
              return (
                <ListItem key={p.purchase_id} title={`Invoice ${p.invoice_number}`} subtitle={formatDate(p.purchase_date)} left={<IconBubble icon="receipt-outline" />}
                  right={<><Money>{formatMoney(p.total_amount, currency)}</Money><View style={{ marginTop: 4 }}><Badge text={st.text} tone={st.tone} /></View></>}
                  onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: p.purchase_id } })} />
              );
            })}

            <SectionHeader title="Payments" />
            {(payments.data ?? []).length === 0 ? <Card><Empty icon="wallet-outline" text="No payments to this supplier yet." /></Card> : (payments.data ?? []).map((p) => {
              const rev = p.status === 'reversed';
              return (
                <ListItem key={p.id} title={formatDate(localDateOf(p.payment_date))} subtitle={methodLabel(p.payment_method)}
                  left={<IconBubble icon={rev ? 'arrow-undo-outline' : 'arrow-up-outline'} tone={rev ? 'muted' : 'ok'} />}
                  right={<><Money color={rev ? colors.muted : colors.ok}>{formatMoney(p.amount, currency)}</Money>{rev ? <View style={{ marginTop: 4 }}><Badge text="Reversed" tone="muted" /></View> : null}</>}
                  onPress={() => router.push({ pathname: '/payments/[id]', params: { id: p.id } })} />
              );
            })}

            {canWrite(role) ? (
              <Button title={s.is_active ? 'Deactivate supplier' : 'Reactivate supplier'} kind={s.is_active ? 'danger' : 'secondary'} onPress={onToggle} loading={toggle.isPending} style={{ marginTop: space.lg }} />
            ) : null}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
