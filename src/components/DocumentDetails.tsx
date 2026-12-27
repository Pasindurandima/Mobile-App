import React from 'react';
import { View } from 'react-native';
import { useBusiness } from '../context/BusinessContext';
import { formatMoney } from '../lib/money';
import type { Quotation, QuotationItem } from '../lib/types';
import { colors, space } from '../theme';
import { SectionCard } from './heroes';
import { Avatar, Badge, Card, Divider, KV, Money, Muted, Row, T, Tone } from './ui';

/** Read-only view of a quotation or invoice: customer, dates, products, totals and texts. */
export function DocumentDetails({ onCustomer, customer, badge, dates, items, subtotal, discount, total, terms, notes, itemNotes }: {
  /** Serial numbers and warranty under each product (key: product name in lower case). */
  itemNotes?: Map<string, string>;
  onCustomer?: () => void; customer: Quotation['customers']; badge: { text: string; tone: Tone }; dates: [label: string, value: string][];
  items: QuotationItem[]; subtotal: number; discount: number; total: number; terms: string | null; notes: string | null;
}) {
  const { currency } = useBusiness();
  return (
    <>
      <Card style={{ borderRadius: 22, padding: 18, marginBottom: space.lg }} onPress={onCustomer} accessibilityLabel={onCustomer ? `Open customer ${customer?.customer_name ?? ''}` : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Avatar name={customer?.customer_name ?? ''} size={46} />
          <View style={{ flex: 1, minWidth: 0, marginHorizontal: 12 }}>
            <T v="h" numberOfLines={1}>{customer?.customer_name}</T>
            <Muted>{customer?.phone ?? 'No phone saved'}</Muted>
          </View>
          <View><Badge text={badge.text} tone={badge.tone} /></View>
        </View>
        <Divider style={{ marginVertical: 12 }} />
        {dates.map(([label, value]) => <KV key={label} label={label} value={value} />)}
      </Card>

      <SectionCard icon="cube-outline" tone="accent" title="Products">
        {items.map((i) => (
          <Row key={i.id} style={{ paddingBottom: 12, marginBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
              <T v="bodyStrong">{i.product_name}</T>
              <Muted>{Number(i.quantity)} x {formatMoney(i.unit_price, currency)}{Number(i.discount_amount) > 0 ? `  (-${formatMoney(i.discount_amount, currency)})` : ''}</Muted>
              {itemNotes?.get(i.product_name.trim().toLowerCase()) ? <T v="small" color={colors.primary} style={{ marginTop: 2 }}>{itemNotes.get(i.product_name.trim().toLowerCase())}</T> : null}
            </View>
            <Money>{formatMoney(i.line_total, currency)}</Money>
          </Row>
        ))}
        <KV label="Subtotal" value={formatMoney(subtotal, currency)} />
        {Number(discount) > 0 ? <KV label="Discount" value={`-${formatMoney(discount, currency)}`} /> : null}
        <Row style={{ paddingTop: 6 }}><T v="bodyStrong">Grand total</T><Money big>{formatMoney(total, currency)}</Money></Row>
      </SectionCard>

      {terms || notes ? (
        <Card style={{ borderRadius: 22, padding: 18, marginBottom: space.lg }}>
          {terms ? <><Muted>Terms and conditions</Muted><T>{terms}</T></> : null}
          {notes ? <View style={{ marginTop: terms ? 12 : 0 }}><Muted>Notes</Muted><T>{notes}</T></View> : null}
        </Card>
      ) : null}
    </>
  );
}
