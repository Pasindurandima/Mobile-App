import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { confirmAction } from '../../src/lib/confirm';
import { formatDate, isValidISODate, todayISO } from '../../src/lib/dates';
import { formatQty, inventoryError, ORDER_BADGE, ORDER_NEXT, OnlineOrder, OrderStatus, PAYMENT_TYPES, PAYOUT_TEXT } from '../../src/lib/inventory';
import { formatMoney, fromCents, parseMoneyOrZero, toCents } from '../../src/lib/money';
import { canManage, canWrite } from '../../src/lib/types';
import { useContact } from '../../src/lib/useContact';
import { serialNotes } from '../../src/lib/scan';
import type { SerialDetail } from '../../src/lib/types';
import { ListHero, SectionCard } from '../../src/components/heroes';
import { useToast } from '../../src/components/toast';
import { Badge, Button, DateField, Field, IconName, KV, Money, Muted, QueryState, Row, Screen, T } from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

type Line = { id: string; product_name: string; quantity: number; unit_price: number; line_total: number };
const STEP: Record<OrderStatus, { title: string; icon: IconName; ask: string; kind: 'primary' | 'secondary' | 'danger' }> = {
  pending: { title: '', icon: 'time-outline', ask: '', kind: 'primary' },
  shipped: { title: 'Mark as sent', icon: 'paper-plane-outline', ask: 'Handed to the courier? The order can no longer be edited.', kind: 'primary' },
  delivered: { title: 'Mark as delivered', icon: 'checkmark-done', ask: 'Did the buyer receive the order?', kind: 'secondary' },
  returned: { title: 'Mark as returned', icon: 'arrow-undo-outline', ask: 'Did the items come back to you? They go back into stock.', kind: 'danger' },
  cancelled: { title: 'Cancel order', icon: 'close-circle-outline', ask: 'The items go back into stock. This cannot be undone.', kind: 'danger' },
};

export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { currency, role } = useBusiness();
  const write = canWrite(role);
  const order = useQuery({ queryKey: ['online-order', id], queryFn: async () => unwrap(await supabase.from('online_orders').select('*').eq('id', id).single()) as unknown as OnlineOrder });
  const lines = useQuery({ queryKey: ['online-order-items', id], queryFn: async () => unwrap(await supabase.from('online_order_items').select('*').eq('order_id', id).order('line_no')) as unknown as Line[] });
  const o = order.data;
  const units = useQuery({
    queryKey: ['order-serials', id],
    queryFn: async () => ((await supabase.from('serial_details').select('*').eq('order_id', id)).data ?? []) as SerialDetail[],
  });
  const notes = serialNotes(units.data ?? []);
  const [amount, setAmount] = useState<string | null>(null);
  const [paidOn, setPaidOn] = useState(todayISO());
  const [track, setTrack] = useState<{ courier: string; number: string } | null>(null);
  const contact = useContact();

  const done = async (message: string) => { toast.show(message); await qc.invalidateQueries(); };
  const fail = (e: Error) => showAlert('Could not save', inventoryError(e.message));
  const setStatus = useMutation({
    mutationFn: async (s: OrderStatus) => { unwrap(await supabase.rpc('set_online_order_status', { p_order: id, p_status: s })); return s; },
    onSuccess: (s) => done(`Order ${ORDER_BADGE[s].text.toLowerCase()}`), onError: fail,
  });
  const saveTracking = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('set_online_order_status', { p_order: id, p_status: null, p_courier: track!.courier.trim() || null, p_tracking: track!.number.trim() || null })),
    onSuccess: () => { setTrack(null); return done('Delivery details saved'); }, onError: fail,
  });
  const payout = useMutation({
    mutationFn: async (clear: boolean) => {
      const value = clear ? null : parseMoneyOrZero(amount ?? '');
      if (!clear && (value === null || !amount?.trim())) throw new Error('Enter the amount received');
      if (!clear && (!isValidISODate(paidOn) || paidOn > todayISO())) throw new Error('Pick a date that is not in the future');
      unwrap(await supabase.rpc('set_online_order_payout', { p_order: id, p_amount: value, p_date: clear ? null : paidOn }));
      return clear;
    },
    onSuccess: (clear) => { setAmount(null); return done(clear ? 'Payout removed' : 'Payout saved'); }, onError: fail,
  });
  const del = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('delete_online_order', { p_order: id })),
    onSuccess: async () => { router.back(); await done('Order deleted'); }, onError: fail,
  });

  const text = o ? PAYOUT_TEXT[o.payment_type] : PAYOUT_TEXT.platform;
  const fees = o && o.payout_amount !== null && o.payment_type !== 'prepaid' ? toCents(o.total_amount) - toCents(o.payout_amount) : null;
  const busy = setStatus.isPending || payout.isPending || del.isPending || saveTracking.isPending;
  const trackingText = o ? `Hello${o.customer_name ? ` ${o.customer_name}` : ''}, your order ${o.order_number} was sent${o.courier ? ` by ${o.courier}` : ''}.${o.tracking_number ? ` Tracking number: ${o.tracking_number}.` : ''}${o.payment_type === 'cod' ? ` Please keep ${formatMoney(o.total_amount, currency)} ready for the courier.` : ''} Thank you!` : '';
  return (
    <Screen hero={<ListHero label={o ? `${o.channel} ${o.order_number}` : 'Order'} value={o ? formatMoney(o.total_amount, currency) : order.error ? '-' : null}
      note={o ? `${formatDate(o.order_date)} · ${PAYMENT_TYPES.find((p) => p.value === o.payment_type)!.label}` : undefined} />}>
      <QueryState isLoading={order.isLoading || lines.isLoading} error={order.error ? new Error(inventoryError((order.error as Error).message)) : lines.error}>
        {o ? (
          <>
            <SectionCard icon="cube-outline" tone="accent" title="Items" text={o.status === 'returned' || o.status === 'cancelled' ? 'Back in stock' : 'Taken from stock'}>
              <Row style={{ marginTop: -8, marginBottom: 10 }}><Muted>Status</Muted><Badge text={ORDER_BADGE[o.status].text} tone={ORDER_BADGE[o.status].tone} /></Row>
              {(lines.data ?? []).map((l) => (
                <Row key={l.id} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                    <T v="bodyStrong">{l.product_name}</T>
                    <Muted>{formatQty(l.quantity)} x {formatMoney(l.unit_price, currency)}</Muted>
                    {notes.get(l.product_name.trim().toLowerCase()) ? <T v="small" color={colors.primary}>{notes.get(l.product_name.trim().toLowerCase())}</T> : null}
                  </View>
                  <Money>{formatMoney(l.line_total, currency)}</Money>
                </Row>
              ))}
              {Number(o.delivery_charge) > 0 ? <KV label="Delivery charge" value={formatMoney(o.delivery_charge, currency)} /> : null}
              {o.notes ? <Muted style={{ marginTop: 8 }}>{o.notes}</Muted> : null}
            </SectionCard>

            {o.customer_name || o.customer_phone || o.delivery_address || o.courier || o.tracking_number || (write && o.payment_type !== 'platform') ? (
              <SectionCard icon="location-outline" tone="info" title="Delivery">
                {o.customer_name ? <KV label="Buyer" value={o.customer_name} /> : null}
                {o.customer_phone ? <KV label="Phone" value={o.customer_phone} /> : null}
                {o.delivery_address ? <Muted style={{ marginVertical: 4 }}>{o.delivery_address}</Muted> : null}
                {track ? (
                  <View style={{ marginTop: 8 }}>
                    <Field label="Courier" icon="bicycle-outline" value={track.courier} onChangeText={(courier) => setTrack({ ...track, courier })} />
                    <Field label="Tracking number" icon="navigate-outline" value={track.number} onChangeText={(number) => setTrack({ ...track, number })} autoCapitalize="characters" autoCorrect={false} />
                    <Row>
                      <Button title="Cancel" kind="secondary" onPress={() => setTrack(null)} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                      <Button title="Save" onPress={() => saveTracking.mutate()} loading={saveTracking.isPending} style={{ flex: 1, marginBottom: 0 }} />
                    </Row>
                  </View>
                ) : (
                  <>
                    <KV label="Courier" value={o.courier ?? 'Not set'} />
                    <KV label="Tracking number" value={o.tracking_number ?? 'Not set'} />
                    {write && o.status !== 'cancelled' && o.status !== 'returned' ? <Button title={o.tracking_number ? 'Change courier or tracking' : 'Add courier and tracking'} icon="navigate-outline" kind="ghost" compact
                      onPress={() => setTrack({ courier: o.courier ?? '', number: o.tracking_number ?? '' })} style={{ alignSelf: 'flex-start', marginBottom: 0 }} /> : null}
                  </>
                )}
                {o.customer_phone ? (
                  <Row style={{ marginTop: 10 }}>
                    <Button title="Call" icon="call-outline" kind="secondary" compact onPress={() => contact.call(o.customer_phone)} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                    <Button title="Send tracking" icon="logo-whatsapp" kind="secondary" compact onPress={() => contact.whatsApp(o.customer_phone, trackingText)} style={{ flex: 1, marginBottom: 0 }} />
                  </Row>
                ) : null}
              </SectionCard>
            ) : null}

            <SectionCard icon="wallet-outline" tone="ok" title={o.payment_type === 'platform' ? `Payout from ${o.channel}` : text.from}>
              <KV label="Order total" value={formatMoney(o.total_amount, currency)} />
              {o.payout_amount !== null ? <KV label={o.payout_on ? 'Received' : 'Expected'} value={formatMoney(o.payout_amount, currency)} color={o.payout_on ? colors.ok : undefined} /> : null}
              {fees !== null && fees > 0 ? <KV label={text.fee} value={`-${formatMoney(fromCents(fees), currency)}`} /> : null}
              {o.payout_on ? (
                <>
                  <Row style={{ marginTop: 8 }}><Badge text={`Paid on ${formatDate(o.payout_on)}`} tone="ok" icon="checkmark-circle" /></Row>
                  {canManage(role) ? <Button title="Undo payout" kind="ghost" compact disabled={busy} onPress={() => confirmAction('Remove this payout?', 'The order will show as not paid.', 'Remove', () => payout.mutate(true))} style={{ alignSelf: 'flex-start', marginBottom: 0 }} /> : null}
                </>
              ) : write && o.status !== 'cancelled' ? (amount === null ? (
                <Button title={o.payment_type === 'cod' ? 'Record cash from courier' : o.payment_type === 'prepaid' ? 'Record payment from buyer' : 'Record payout received'} icon="cash-outline" onPress={() => setAmount(o.payout_amount !== null ? Number(o.payout_amount).toFixed(2) : Number(o.total_amount).toFixed(2))} style={{ marginTop: 10, marginBottom: 0 }} />
              ) : (
                <View style={{ marginTop: 10 }}>
                  <Field label="Amount received" icon="cash-outline" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
                  <DateField label="Received on" value={paidOn} onChange={setPaidOn} maximumDate={todayISO()} />
                  <Row>
                    <Button title="Cancel" kind="secondary" onPress={() => setAmount(null)} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                    <Button title="Save" kind="accent" onPress={() => payout.mutate(false)} loading={payout.isPending} style={{ flex: 1, marginBottom: 0, borderRadius: radii.md }} />
                  </Row>
                </View>
              )) : null}
            </SectionCard>

            {write ? ORDER_NEXT[o.status].map((s) => (
              <Button key={s} title={STEP[s].title} icon={STEP[s].icon} kind={STEP[s].kind} disabled={busy}
                onPress={() => confirmAction(`${STEP[s].title}?`, STEP[s].ask, STEP[s].title, () => setStatus.mutate(s), STEP[s].kind === 'danger')} />
            )) : null}
            {write && o.status === 'pending' ? <Button title="Edit order" icon="create-outline" kind="secondary" disabled={busy} onPress={() => router.push({ pathname: '/orders/form', params: { id } })} /> : null}
            {canManage(role) && o.status === 'pending' ? <Button title="Delete order" icon="trash-outline" kind="danger" disabled={busy} onPress={() => confirmAction('Delete this order?', 'The items go back into stock.', 'Delete', () => del.mutate())} /> : null}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
