import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { formatDate, isValidISODate, todayISO } from '../../src/lib/dates';
import { formatQty, inventoryError, ProductStock, STOCK_BADGE, StockMovement, stockState } from '../../src/lib/inventory';
import { formatMoney, parseQty } from '../../src/lib/money';
import { warrantyText } from '../../src/lib/scan';
import { useProducts } from '../../src/lib/useProducts';
import { canWrite, SerialDetail } from '../../src/lib/types';
import { ListHero, SectionCard } from '../../src/components/heroes';
import { useToast } from '../../src/components/toast';
import { Badge, Button, Chips, DateField, Empty, Field, IconBubble, IconName, KV, Muted, QueryState, Row, Screen, Segmented, T, Tone } from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

type Mode = 'count' | 'add' | 'remove';
type Reason = 'opening' | 'count' | 'damaged' | 'returned' | 'other';
const REASONS: Record<Mode, { value: Reason; label: string }[]> = {
  count: [{ value: 'count', label: 'Shelf count' }, { value: 'opening', label: 'Opening stock' }],
  add: [{ value: 'opening', label: 'Opening stock' }, { value: 'returned', label: 'Returned by customer' }, { value: 'other', label: 'Other' }],
  remove: [{ value: 'damaged', label: 'Damaged or lost' }, { value: 'other', label: 'Used / other' }],
};
const REASON_LABEL: Record<string, string> = { opening: 'Opening stock', count: 'Shelf count', damaged: 'Damaged or lost', returned: 'Returned by customer', other: 'Adjustment', warranty: 'Warranty replacement' };
const KIND: Record<StockMovement['kind'], { icon: IconName; tone: Tone; label: (m: StockMovement) => string }> = {
  purchase: { icon: 'arrow-down', tone: 'ok', label: (m) => `Bought · invoice ${m.ref_label}` },
  invoice: { icon: 'arrow-up', tone: 'info', label: (m) => `Sold · ${m.ref_label}` },
  online_order: { icon: 'cart-outline', tone: 'accent', label: (m) => `Order · ${m.ref_label}` },
  adjustment: { icon: 'create-outline', tone: 'muted', label: (m) => REASON_LABEL[m.ref_label] ?? 'Adjustment' },
  return: { icon: 'arrow-undo-outline', tone: 'ok', label: (m) => `Customer return · ${m.ref_label}` },
};

/** Stock of one product: what came in and went out, and changing it by hand. */
export default function ProductStockPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { role, currency } = useBusiness();
  const write = canWrite(role);
  const stock = useQuery({ queryKey: ['stock-one', id], queryFn: async () => unwrap(await supabase.from('product_stock').select('*').eq('product_id', id).single()) as unknown as ProductStock });
  const moves = useQuery({
    queryKey: ['stock-moves', id],
    queryFn: async () => unwrap(await supabase.from('stock_movements').select('*').eq('product_id', id).order('happened_on', { ascending: false }).order('created_at', { ascending: false }).limit(200)) as unknown as StockMovement[],
  });
  const p = stock.data;
  const product = useProducts(p?.business_id ?? '').data?.find((x) => x.id === id);
  // Serial numbers of this product. Empty until migration 012 has been run.
  const units = useQuery({
    queryKey: ['product-serials', id],
    queryFn: async () => ((await supabase.from('serial_details').select('*').eq('product_id', id).order('created_at', { ascending: false }).limit(300)).data ?? []) as SerialDetail[],
  });

  const [mode, setMode] = useState<Mode>('count');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<Reason>('count');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayISO());
  const [level, setLevel] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const amount = mode === 'count' && qty.trim() === '0' ? 0 : parseQty(qty);
  const qtyError = amount === null ? (mode === 'count' ? 'Enter how many there are (0 or more)' : 'Enter a number above 0') : null;

  function changeMode(m: Mode) { setMode(m); setReason(REASONS[m][0].value); setTried(false); }

  const adjust = useMutation({
    mutationFn: async () => {
      setTried(true);
      if (amount === null || !isValidISODate(date)) throw new Error('validation');
      const change = mode === 'remove' ? -amount : amount;
      return unwrap(await supabase.rpc('adjust_stock', { p_product: id, p_mode: mode === 'count' ? 'count' : 'change', p_quantity: change, p_reason: reason, p_note: note.trim() || null, p_date: date })) as number;
    },
    onSuccess: async (now) => { setQty(''); setNote(''); setTried(false); toast.show(`Saved. Now ${formatQty(now, p?.unit)} in stock`); await qc.invalidateQueries(); },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not save', inventoryError(e.message)); },
  });
  const saveLevel = useMutation({
    mutationFn: async () => {
      const v = level!.trim() === '' ? null : level!.trim() === '0' ? 0 : parseQty(level!);
      if (level!.trim() !== '' && v === null) throw new Error('Enter a number, or leave it empty to turn the warning off');
      unwrap(await supabase.from('products').update({ reorder_level: v }).eq('id', id).select().single());
    },
    onSuccess: async () => { setLevel(null); toast.show('Low stock level saved'); await qc.invalidateQueries(); },
    onError: (e: Error) => showAlert('Could not save', inventoryError(e.message)),
  });

  const state = p ? stockState(p) : 'none';
  return (
    <Screen refreshing={stock.isRefetching} onRefresh={() => { stock.refetch(); moves.refetch(); }}
      hero={<ListHero label={p?.product_name ?? 'Product'} value={p ? formatQty(p.in_stock, p.unit) : stock.error ? '-' : null} note={p ? `${STOCK_BADGE[state].text}${p.reorder_level !== null ? ` · warn at ${formatQty(p.reorder_level)}` : ''}` : undefined} />}>
      <QueryState isLoading={stock.isLoading} error={stock.error ? new Error(inventoryError((stock.error as Error).message)) : null} onRetry={() => stock.refetch()}>
        {p ? (
          <>
            <SectionCard icon="pricetag-outline" tone="accent" title="Product">
              <KV label="Cost price" value={p.cost_price ? formatMoney(p.cost_price, currency) : 'Not set'} />
              <KV label="Selling price" value={p.selling_price ? formatMoney(p.selling_price, currency) : 'Not set'} />
              {product?.barcode ? <KV label="Barcode" value={product.barcode} /> : null}
              {product?.alt_barcodes?.length ? <KV label="Other barcodes" value={product.alt_barcodes.join(', ')} /> : null}
              {product?.warranty_months ? <KV label="Warranty" value={`${product.warranty_months} months`} /> : null}
              {write ? <Button title="Edit product" icon="create-outline" kind="ghost" compact onPress={() => router.push({ pathname: '/products/form', params: { id } })} style={{ alignSelf: 'flex-start', marginBottom: 0 }} /> : null}
            </SectionCard>

            {units.data?.length ? (
              <SectionCard icon="barcode-outline" tone="info" title="Serial numbers" text={`${units.data.filter((u) => u.state === 'in_stock').length} in stock, ${units.data.filter((u) => u.state === 'sold').length} sold`}>
                {units.data.map((u, n) => (
                  <Pressable key={u.id} onPress={() => router.push({ pathname: '/warranty', params: { serial: u.serial } })} accessibilityRole="button" accessibilityLabel={`Serial ${u.serial}`}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: n ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
                    <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                      <T v="bodyStrong" numberOfLines={1}>{u.serial}</T>
                      <Muted numberOfLines={1}>{u.state === 'sold' ? `${u.customer_name ?? 'Sold'} · ${warrantyText(u.warranty_until, todayISO())}` : u.state === 'in_stock' ? `In stock${u.purchase_number ? ` · ${u.purchase_number}` : ''}` : u.state === 'reserved' ? 'On a draft invoice' : 'Not sold'}</Muted>
                    </View>
                    <Badge text={u.state === 'sold' ? 'Sold' : u.state === 'in_stock' ? 'In stock' : u.state === 'reserved' ? 'Draft' : 'Free'} tone={u.state === 'sold' ? 'info' : u.state === 'in_stock' ? 'ok' : 'muted'} />
                  </Pressable>
                ))}
              </SectionCard>
            ) : null}

            <SectionCard icon="stats-chart-outline" title="Where the stock went">
              <KV label="Bought" value={`+ ${formatQty(p.bought)}`} color={colors.ok} />
              <KV label="Sold on invoices" value={`- ${formatQty(p.sold)}`} />
              <KV label="Sent on orders" value={`- ${formatQty(p.sent_online)}`} />
              <KV label="Changed by hand" value={`${Number(p.adjusted) < 0 ? '-' : '+'} ${formatQty(Math.abs(Number(p.adjusted)))}`} />
              <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
              <KV label="In stock now" value={formatQty(p.in_stock, p.unit)} color={Number(p.in_stock) < 0 ? colors.danger : undefined} strong />
              {Number(p.in_stock) < 0 ? <Muted style={{ marginTop: 6 }}>Below zero: more was sold than bought. Record the missing purchase, or count the shelf.</Muted> : null}
            </SectionCard>

            {write ? (
              <SectionCard icon="create-outline" tone="accent" title="Change the stock" text="For opening stock, a shelf count or damaged items">
                <Segmented<Mode> value={mode} onChange={changeMode} options={[{ value: 'count', label: 'Count' }, { value: 'add', label: 'Add' }, { value: 'remove', label: 'Remove' }]} />
                <Field label={mode === 'count' ? 'How many are on the shelf now?' : mode === 'add' ? 'How many to add?' : 'How many to remove?'} icon="cube-outline"
                  value={qty} onChangeText={setQty} keyboardType="decimal-pad" placeholder="0" error={tried ? qtyError : null}
                  hint={mode === 'count' && amount !== null ? `Change: ${amount - Number(p.in_stock) >= 0 ? '+' : ''}${formatQty(amount - Number(p.in_stock))}` : undefined} />
                <Chips wrap value={reason} onChange={setReason} options={REASONS[mode]} />
                <DateField label="Date" value={date} onChange={setDate} maximumDate={todayISO()} />
                <Field label="Note (optional)" icon="create-outline" value={note} onChangeText={setNote} placeholder="For example: 2 broken in transport" />
                <Button title="Save" icon="checkmark" kind="accent" onPress={() => adjust.mutate()} loading={adjust.isPending} style={{ marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
              </SectionCard>
            ) : null}

            {write ? (
              <SectionCard icon="notifications-outline" tone="warn" title="Low stock warning" text="Shows this product under Needs buying">
                {level === null ? (
                  <Row>
                    <T>{p.reorder_level === null ? 'Off' : `When ${formatQty(p.reorder_level, p.unit)} or fewer are left`}</T>
                    <Button title="Change" kind="secondary" compact onPress={() => setLevel(p.reorder_level === null ? '' : String(Number(p.reorder_level)))} style={{ marginTop: 0, marginBottom: 0 }} />
                  </Row>
                ) : (
                  <>
                    <Field label="Warn when this many or fewer are left" value={level} onChangeText={setLevel} keyboardType="decimal-pad" placeholder="Empty: no warning" />
                    <Row>
                      <Button title="Cancel" kind="secondary" onPress={() => setLevel(null)} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                      <Button title="Save" onPress={() => saveLevel.mutate()} loading={saveLevel.isPending} style={{ flex: 1, marginBottom: 0 }} />
                    </Row>
                  </>
                )}
              </SectionCard>
            ) : null}

            <SectionCard icon="time-outline" tone="info" title="History">
              {(moves.data ?? []).length === 0 ? <Empty icon="time-outline" text="No stock records for this product yet." /> : (moves.data ?? []).map((m, n) => {
                const k = KIND[m.kind];
                const open = m.kind === 'purchase' ? () => router.push({ pathname: '/purchases/[id]', params: { id: m.ref_id } })
                  : m.kind === 'invoice' ? () => router.push({ pathname: '/invoices/[id]', params: { id: m.ref_id } })
                  : m.kind === 'online_order' ? () => router.push({ pathname: '/orders/[id]', params: { id: m.ref_id } })
                  : m.kind === 'return' ? () => router.push({ pathname: '/returns/[id]', params: { id: m.ref_id } }) : undefined;
                return (
                  <Row key={`${m.kind}${m.ref_id}${n}`} style={{ paddingVertical: 10, borderTopWidth: n ? 1 : 0, borderTopColor: colors.border }}>
                    <IconBubble icon={k.icon} tone={k.tone} size={36} />
                    <View style={{ flex: 1, minWidth: 0, marginHorizontal: 12 }}>
                      <T v="bodyStrong" numberOfLines={1} onPress={open} color={open ? colors.primary : undefined}>{k.label(m)}</T>
                      <Muted>{formatDate(m.happened_on)}</Muted>
                    </View>
                    <Badge text={`${Number(m.quantity) > 0 ? '+' : '-'} ${formatQty(Math.abs(Number(m.quantity)))}`} tone={Number(m.quantity) > 0 ? 'ok' : 'muted'} />
                  </Row>
                );
              })}
            </SectionCard>
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
