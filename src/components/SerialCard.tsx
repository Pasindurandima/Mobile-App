import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { formatDate, todayISO } from '../lib/dates';
import { warrantyState, warrantyText } from '../lib/scan';
import { canWrite, SerialDetail } from '../lib/types';
import { useBusiness } from '../context/BusinessContext';
import { useContact } from '../lib/useContact';
import { colors, radii, space } from '../theme';
import { Badge, Button, Card, KV, Muted, Row, T, Tone } from './ui';

const STATE: Record<SerialDetail['state'], { text: string; tone: Tone }> = {
  sold: { text: 'Sold', tone: 'info' }, reserved: { text: 'On a draft invoice', tone: 'muted' },
  in_stock: { text: 'In stock', tone: 'ok' }, unknown: { text: 'Not sold', tone: 'muted' }, faulty: { text: 'Faulty', tone: 'danger' },
};
const W_TONE = { active: 'ok', ending: 'warn', expired: 'danger', none: 'muted' } as const;

/** One unit: what it is, who has it, and its warranty. */
export function SerialCard({ s, onDelete }: { s: SerialDetail; onDelete?: () => void }) {
  const router = useRouter();
  const contact = useContact();
  const { role } = useBusiness();
  const today = todayISO();
  const w = warrantyState(s.warranty_until, today);
  return (
    <Card style={{ borderRadius: 22, padding: 18, borderLeftWidth: 5, borderLeftColor: s.state === 'sold' ? (w.state === 'expired' ? colors.danger : w.state === 'ending' ? colors.warnFill : colors.ok) : colors.border }}>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
          <T v="h" numberOfLines={2}>{s.product_name}</T>
          <Muted>S/N {s.serial}</Muted>
        </View>
        <Badge text={STATE[s.state].text} tone={STATE[s.state].tone} />
      </Row>
      {s.open_claim_id ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, padding: 10, borderRadius: radii.md, backgroundColor: colors.warnBg }}>
          <T v="small" color={colors.warn} style={{ flex: 1 }}>On warranty claim {s.open_claim_number}</T>
          <Button title="Open" kind="ghost" compact onPress={() => router.push({ pathname: '/claims/[id]', params: { id: s.open_claim_id! } })} style={{ marginTop: 0, marginBottom: 0, minHeight: 32, paddingVertical: 2 }} />
        </View>
      ) : null}

      {s.state === 'sold' ? (
        <View style={{ marginTop: space.md, padding: 14, borderRadius: radii.lg, backgroundColor: w.state === 'expired' ? colors.dangerBg : w.state === 'ending' ? colors.warnBg : w.state === 'active' ? colors.okBg : colors.surfaceAlt }}>
          <T v="title" color={w.state === 'expired' ? colors.danger : w.state === 'none' ? colors.muted : w.state === 'ending' ? colors.warn : '#15803D'}>
            {w.state === 'none' ? 'No warranty set' : w.state === 'expired' ? 'Warranty ended' : 'In warranty'}
          </T>
          <T v="small">{s.warranty_until ? `${warrantyText(s.warranty_until, today)} · until ${formatDate(s.warranty_until)}` : 'Set warranty months on the product to see this.'}</T>
          {s.warranty ? <Muted>{s.warranty} months from {formatDate(s.sold_on)}</Muted> : null}
        </View>
      ) : null}

      <View style={{ marginTop: space.md }}>
        {s.customer_name ? <KV label="Customer" value={s.customer_name} /> : null}
        {s.customer_phone ? <KV label="Phone" value={s.customer_phone} /> : null}
        {s.sold_on ? <KV label="Sold on" value={formatDate(s.sold_on)} /> : null}
        {s.invoice_number ? <KV label="Invoice" value={`${s.invoice_number}${s.invoice_status === 'cancelled' ? ' (cancelled)' : s.invoice_status === 'draft' ? ' (draft)' : ''}`} /> : null}
        {s.order_number ? <KV label="Order" value={`${s.channel} ${s.order_number}${s.order_status === 'returned' || s.order_status === 'cancelled' ? ` (${s.order_status})` : ''}`} /> : null}
        {s.purchase_number ? <KV label="Bought" value={`${s.purchase_number} · ${formatDate(s.purchase_date)}`} /> : null}
        {s.shop_name ? <KV label="Supplier" value={s.shop_name} /> : null}
        {s.return_number ? <KV label="Returned" value={`${s.return_number}${s.returned_on ? ` · ${formatDate(s.returned_on)}` : ''}${s.faulty ? ' · faulty' : ''}`} /> : null}
        {s.replaces_serial ? <KV label="Replaces" value={`S/N ${s.replaces_serial} (warranty carried over)`} /> : null}
        {s.replaced_by_serial ? <KV label="Replaced by" value={`S/N ${s.replaced_by_serial}`} /> : null}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {s.customer_phone ? <Button title="Call" icon="call-outline" kind="secondary" compact onPress={() => contact.call(s.customer_phone)} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
        {s.customer_phone ? <Button title="WhatsApp" icon="logo-whatsapp" kind="secondary" compact onPress={() => contact.whatsApp(s.customer_phone)} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
        {s.invoice_id ? <Button title="Invoice" icon="document-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/invoices/[id]', params: { id: s.invoice_id! } })} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
        {s.order_id ? <Button title="Order" icon="cart-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/orders/[id]', params: { id: s.order_id! } })} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
        {s.customer_id ? <Button title="Customer" icon="person-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/customers/[id]', params: { id: s.customer_id! } })} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
        {canWrite(role) && !s.open_claim_id && s.state !== 'faulty' && 'open_claim_id' in s ? (
          <Button title="Warranty claim" icon="construct-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/claims/new', params: { serial: s.id } })} style={{ marginTop: 0, marginBottom: 0 }} />
        ) : null}
        {s.replaced_by_serial ? <Button title="New unit" icon="swap-horizontal-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/warranty', params: { serial: s.replaced_by_serial! } })} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
        {onDelete && (s.state === 'in_stock' || s.state === 'unknown') ? <Button title="Delete" icon="trash-outline" kind="danger" compact onPress={onDelete} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
      </View>
    </Card>
  );
}

export const warrantyTone = (until: string | null) => W_TONE[warrantyState(until, todayISO()).state];
