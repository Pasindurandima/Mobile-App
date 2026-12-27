import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate, localDateOf } from '../../src/lib/dates';
import { formatMoney, toCents } from '../../src/lib/money';
import { PAYMENT_STATE_BADGE, paymentState } from '../../src/lib/labels';
import { confirmAction } from '../../src/lib/confirm';
import { Allocation, canManage, canWrite, PurchaseBalance, PurchaseItem } from '../../src/lib/types';
import { showAlert } from '../../src/lib/alert';
import { useToast } from '../../src/components/toast';
import { PurchaseDueDate } from '../../src/components/PurchaseDueDate';
import {
  Badge, Button, Card, Divider, Empty, IconBubble, KV, ListItem, Money, Muted, QueryState, Row, Screen, SectionHeader, T,
} from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

export default function PurchaseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { currency, role } = useBusiness();

  const bal = useQuery({
    queryKey: ['purchase', id],
    queryFn: async () => unwrap(await supabase.from('purchase_balances').select('*').eq('purchase_id', id).single()) as unknown as PurchaseBalance,
  });
  const meta = useQuery({
    queryKey: ['purchase-meta', id],
    queryFn: async () => unwrap(await supabase.from('purchases').select('notes, shops(shop_name)').eq('id', id).single()) as unknown as { notes: string | null; shops: { shop_name: string } | null },
  });
  const items = useQuery({
    queryKey: ['purchase-items', id],
    queryFn: async () => unwrap(await supabase.from('purchase_items').select('*').eq('purchase_id', id)) as unknown as PurchaseItem[],
  });
  const allocs = useQuery({
    queryKey: ['purchase-allocs', id],
    queryFn: async () => unwrap(await supabase.from('payment_allocations').select('*, payments(payment_date, status, payment_method)').eq('purchase_id', id).order('created_at')) as unknown as (Allocation & { payments: { payment_date: string; status: string; payment_method: string } })[],
  });

  const del = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('delete_purchase', { p_purchase: id })),
    onSuccess: async () => { await qc.invalidateQueries(); toast.show('Purchase deleted'); router.back(); },
    onError: (e: Error) => showAlert('Cannot delete', e.message),
  });
  const confirmDelete = () => confirmAction('Delete purchase?', 'This cannot be undone. Only purchases with no payments applied can be deleted.', 'Delete', () => del.mutate());

  const p = bal.data;
  const state = p ? paymentState(p) : 'unpaid';
  const badge = PAYMENT_STATE_BADGE[state];
  const pct = p && toCents(p.total_amount) > 0 ? Math.min(100, Math.round((toCents(p.paid_amount) / toCents(p.total_amount)) * 100)) : 0;
  const refetchAll = () => { bal.refetch(); meta.refetch(); items.refetch(); allocs.refetch(); };

  return (
    <Screen refreshing={bal.isRefetching} onRefresh={refetchAll}>
      <QueryState isLoading={bal.isLoading} error={bal.error} onRetry={refetchAll}>
        {p ? (
          <>
            <Card>
              <Row>
                <View style={{ flex: 1 }}>
                  <Muted>{meta.data?.shops?.shop_name}</Muted>
                  <T v="title">Invoice {p.invoice_number}</T>
                </View>
                <Badge text={badge.text} tone={badge.tone} />
              </Row>
              <Divider style={{ marginVertical: 12 }} />
              <KV label="Purchase date" value={<T v="bodyStrong">{formatDate(p.purchase_date)}</T>} />
              <PurchaseDueDate purchaseId={p.purchase_id} purchaseDate={p.purchase_date} due={p.due_date} canEdit={canWrite(role) && Number(p.outstanding) > 0} />
              {meta.data?.notes ? <><Divider /><Muted>{meta.data.notes}</Muted></> : null}
            </Card>

            <Card>
              <KV label="Invoice total" value={formatMoney(p.total_amount, currency)} />
              <KV label="Paid" value={formatMoney(p.paid_amount, currency)} color={colors.ok} />
              <View style={{ height: 8, borderRadius: radii.pill, backgroundColor: colors.surfaceAlt, marginVertical: 8, overflow: 'hidden' }}
                accessibilityLabel={`${pct} percent paid`}>
                <View style={{ width: `${pct}%`, height: '100%', backgroundColor: colors.ok }} />
              </View>
              <KV label="Outstanding" strong value={formatMoney(p.outstanding, currency)} color={Number(p.outstanding) > 0 ? colors.danger : colors.ok} />
            </Card>

            {canWrite(role) && Number(p.outstanding) > 0 ? (
              <Button title="Pay this invoice" icon="cash-outline" kind="accent"
                onPress={() => router.push({ pathname: '/payments/new', params: { shopId: p.shop_id, purchaseId: p.purchase_id } })} />
            ) : null}

            <SectionHeader title="Products" />
            <Card style={{ paddingVertical: 8 }}>
              {(items.data ?? []).map((i, idx) => (
                <View key={i.id}>
                  {idx > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
                  <Row style={{ paddingVertical: 10 }}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <T v="bodyStrong">{i.product_name}</T>
                      <Muted>{Number(i.quantity)} × {formatMoney(i.unit_price, currency)}</Muted>
                    </View>
                    <Money>{formatMoney(i.line_total, currency)}</Money>
                  </Row>
                </View>
              ))}
            </Card>

            <SectionHeader title="Payments applied" />
            {(allocs.data ?? []).length === 0 ? <Card><Empty icon="wallet-outline" text="No payments applied yet." /></Card> : (allocs.data ?? []).map((a) => {
              const rev = a.payments.status === 'reversed';
              return (
                <ListItem key={a.id} title={formatDate(localDateOf(a.payments.payment_date))}
                  subtitle={`${a.allocation_type === 'auto' ? 'Oldest first (automatic)' : 'Chosen manually'}${rev ? ' · reversed' : ''}`}
                  left={<IconBubble icon={rev ? 'arrow-undo-outline' : 'arrow-up-outline'} tone={rev ? 'muted' : 'ok'} />}
                  right={<Money color={rev ? colors.muted : colors.ok}>{formatMoney(a.allocated_amount, currency)}</Money>}
                  onPress={() => router.push({ pathname: '/payments/[id]', params: { id: a.payment_id } })} />
              );
            })}

            {canManage(role) ? <Button title="Delete purchase" icon="trash-outline" kind="danger" onPress={confirmDelete} loading={del.isPending} style={{ marginTop: 16 }} /> : null}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
