import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate, localDateOf } from '../../src/lib/dates';
import { formatMoney, fromCents, toCents } from '../../src/lib/money';
import { methodLabel } from '../../src/lib/labels';
import { confirmAction } from '../../src/lib/confirm';
import { Allocation, canManage, canWrite, Payment } from '../../src/lib/types';
import { showAlert } from '../../src/lib/alert';
import { useToast } from '../../src/components/toast';
import {
  Badge, Button, Card, Divider, Empty, Field, IconBubble, KV, ListItem, Money, Muted, QueryState, Row, Screen, SectionHeader, T,
} from '../../src/components/ui';
import { colors } from '../../src/theme';

export default function PaymentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { currency, role } = useBusiness();
  const [reason, setReason] = useState('');
  const [showReverse, setShowReverse] = useState(false);

  const pay = useQuery({
    queryKey: ['payment', id],
    queryFn: async () => unwrap(await supabase.from('payments').select('*, shops(shop_name)').eq('id', id).single()) as unknown as Payment,
  });
  const allocs = useQuery({
    queryKey: ['payment-allocs', id],
    queryFn: async () => unwrap(await supabase.from('payment_allocations').select('*, purchases(invoice_number)').eq('payment_id', id).order('created_at')) as unknown as Allocation[],
  });

  const refresh = () => qc.invalidateQueries();
  const allocate = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('allocate_payment', { p_payment: id, p_mode: 'auto', p_allocations: [] })),
    onSuccess: async () => { await refresh(); toast.show('Remaining amount applied to invoices'); },
    onError: (e: Error) => showAlert('Could not allocate', e.message),
  });
  const reverse = useMutation({
    mutationFn: async () => {
      if (reason.trim().length < 3) throw new Error('Enter a reason for the reversal');
      return unwrap(await supabase.rpc('reverse_payment', { p_payment: id, p_reason: reason.trim() }));
    },
    onSuccess: async () => { await refresh(); setShowReverse(false); setReason(''); toast.show('Payment reversed'); },
    onError: (e: Error) => showAlert('Could not reverse', e.message),
  });
  const confirmReverse = () => confirmAction(
    'Reverse this payment?',
    'The payment stays in the history marked as reversed, and the invoices it paid become outstanding again.',
    'Reverse', () => reverse.mutate(),
  );

  const p = pay.data;
  // Sum in integer cents so a fully allocated payment never shows a tiny leftover
  // (e.g. 0.000000001) that would wrongly display the "Allocate remaining" button.
  const usedCents = (allocs.data ?? []).reduce((s, a) => s + toCents(a.allocated_amount), 0);
  const used = fromCents(usedCents);
  const unallocated = p ? fromCents(toCents(p.amount) - usedCents) : 0;
  const reversed = p?.status === 'reversed';

  return (
    <Screen refreshing={pay.isRefetching} onRefresh={() => { pay.refetch(); allocs.refetch(); }}>
      <QueryState isLoading={pay.isLoading} error={pay.error} onRetry={() => pay.refetch()}>
        {p ? (
          <>
            <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
              <IconBubble icon={reversed ? 'arrow-undo' : 'checkmark'} tone={reversed ? 'danger' : 'ok'} size={52} />
              <Money big style={{ marginTop: 12, fontSize: 28, lineHeight: 34, textDecorationLine: reversed ? 'line-through' : 'none' }}>{formatMoney(p.amount, currency)}</Money>
              <T v="bodyStrong" style={{ marginTop: 4 }}>{p.shops?.shop_name}</T>
              <View style={{ marginTop: 8 }}>{reversed ? <Badge text="Reversed" tone="danger" /> : <Badge text="Active" tone="ok" />}</View>
            </Card>
            <Card>
              <KV label="Date" value={<T v="bodyStrong">{formatDate(localDateOf(p.payment_date))}</T>} />
              <KV label="Method" value={<T v="bodyStrong">{methodLabel(p.payment_method)}</T>} />
              {p.reference_number ? <KV label="Reference" value={<T v="bodyStrong">{p.reference_number}</T>} /> : null}
              {p.notes ? <><Divider /><Muted>{p.notes}</Muted></> : null}
              {reversed ? <><Divider /><T v="small" color={colors.danger}>Reversal reason: {p.reversal_reason}</T></> : null}
            </Card>
            <Card>
              <KV label="Applied to invoices" value={formatMoney(used, currency)} />
              <KV label="Unallocated credit" value={formatMoney(unallocated, currency)} color={unallocated > 0 ? colors.warn : colors.text} />
            </Card>

            <SectionHeader title="Invoices paid" />
            {(allocs.data ?? []).length === 0 ? <Card><Empty icon="link-outline" text="Not applied to any invoice yet." /></Card> : (allocs.data ?? []).map((a) => (
              <ListItem key={a.id} title={`Invoice ${a.purchases?.invoice_number ?? ''}`}
                subtitle={`${a.allocation_type === 'auto' ? 'Oldest first (automatic)' : 'Chosen manually'} · ${formatDate(localDateOf(a.created_at))}`}
                left={<IconBubble icon="receipt-outline" />} right={<Money>{formatMoney(a.allocated_amount, currency)}</Money>}
                onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: a.purchase_id } })} />
            ))}

            {!reversed && canWrite(role) && unallocated > 0 ? <Button title="Apply remaining to oldest invoices" icon="git-merge-outline" onPress={() => allocate.mutate()} loading={allocate.isPending} /> : null}
            {!reversed && canManage(role) ? (
              showReverse ? (
                <Card style={{ borderColor: '#FECACA' }}>
                  <Field label="Reason for reversal" value={reason} onChangeText={setReason} multiline placeholder="e.g. Cheque bounced" />
                  <Row>
                    <Button title="Cancel" kind="secondary" onPress={() => setShowReverse(false)} style={{ flex: 1, marginRight: 8 }} />
                    <Button title="Reverse" kind="danger" onPress={confirmReverse} loading={reverse.isPending} style={{ flex: 1 }} />
                  </Row>
                </Card>
              ) : <Button title="Reverse payment" icon="arrow-undo-outline" kind="danger" onPress={() => setShowReverse(true)} />
            ) : null}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
