import React from 'react';
import { View } from 'react-native';
import { useBusiness } from '../context/BusinessContext';
import { methodLabel } from '../lib/labels';
import { formatMoney } from '../lib/money';
import type { InvoicePayment } from '../lib/types';
import { colors } from '../theme';
import { Button, IconBubble, Money, Muted, T } from './ui';

/** One payment received from a customer. Reversed payments stay visible, crossed out. */
export function InvoicePaymentRow({ payment: p, title, onReverse }: { payment: InvoicePayment; title: string; onReverse?: () => void }) {
  const { currency } = useBusiness();
  const reversed = p.status === 'reversed';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <IconBubble icon={reversed ? 'arrow-undo-outline' : 'arrow-down-outline'} tone={reversed ? 'muted' : 'ok'} size={38} />
      <View style={{ flex: 1, minWidth: 0, marginHorizontal: 12 }}>
        <T v="bodyStrong">{title}</T>
        <Muted>{methodLabel(p.payment_method)}{p.reference_number ? ` · ${p.reference_number}` : ''}</Muted>
        {reversed ? <Muted>Reversed: {p.reversal_reason}</Muted> : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Money color={reversed ? colors.muted : colors.ok} style={reversed ? { textDecorationLine: 'line-through' } : undefined}>{formatMoney(p.amount, currency)}</Money>
        {onReverse ? <Button title="Reverse" accessibilityLabel={`Reverse payment of ${formatMoney(p.amount, currency)}`} kind="ghost" compact onPress={onReverse} style={{ marginTop: 0, marginBottom: 0, marginRight: -14, minHeight: 36, paddingVertical: 4 }} /> : null}
      </View>
    </View>
  );
}
