import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { formatDate } from '../../src/lib/dates';
import { methodLabel } from '../../src/lib/labels';
import { formatMoney } from '../../src/lib/money';
import { returnError, SalesReturn } from '../../src/lib/returns';
import { canManage, canWrite } from '../../src/lib/types';
import { ListHero, SectionCard } from '../../src/components/heroes';
import { useToast } from '../../src/components/toast';
import { Badge, Button, Card, Empty, Field, KV, Muted, QueryState, Row, Screen, T } from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

/** One return: what came back, in what state, and how the money was settled. */
export default function ReturnDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { currency, role } = useBusiness();
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');

  const ret = useQuery({
    queryKey: ['return', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('sales_returns').select('*, sales_return_items(*), invoices(invoice_number), customers(customer_name, phone)').eq('id', id).single();
      if (error) throw new Error(returnError(error.message));
      return data as unknown as SalesReturn;
    },
  });
  const voidIt = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('void_sales_return', { p_return: id, p_reason: reason.trim() })),
    onSuccess: async () => { setVoiding(false); setReason(''); toast.show('Return voided'); await qc.invalidateQueries(); },
    onError: (e: Error) => showAlert('Could not void', returnError(e.message)),
  });

  const r = ret.data;
  const money = (n: number) => formatMoney(n, currency);
  const lines = [...(r?.sales_return_items ?? [])].sort((a, b) => a.line_no - b.line_no);
  return (
    <Screen hero={<ListHero label={r?.return_number ?? 'Return'} value={r ? money(r.value_amount) : null}
      note={r ? `${r.customers?.customer_name ?? 'Customer'} · ${formatDate(r.return_date)}` : undefined} />}>
      <QueryState isLoading={ret.isLoading} error={ret.error}>
        {r ? (
          <>
            {r.status === 'void' ? (
              <View style={{ backgroundColor: colors.dangerBg, borderRadius: radii.md, padding: 14, marginBottom: 14 }}>
                <T v="bodyStrong" color={colors.danger}>This return was voided</T>
                <T v="small">{r.void_reason}</T>
                <Muted>Stock, serial numbers and the customer's balance were put back as before.</Muted>
              </View>
            ) : null}
            <Card style={{ borderRadius: 22, padding: 18 }}>
              <Row style={{ marginBottom: 6 }}>
                <T v="h">Items back</T>
                <Badge text={r.status === 'void' ? 'Void' : 'Done'} tone={r.status === 'void' ? 'danger' : 'ok'} />
              </Row>
              {lines.map((l) => (
                <View key={l.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <Row>
                    <T v="bodyStrong" style={{ flex: 1, marginRight: 8 }}>{l.quantity} × {l.product_name}</T>
                    <T v="bodyStrong">{money(Number(l.quantity) * Number(l.unit_value))}</T>
                  </Row>
                  <T v="small" color={l.restock ? '#15803D' : colors.danger}>{l.restock ? 'Good, back in stock' : 'Faulty, kept out of stock'}</T>
                  {l.serials.length ? <Muted>S/N {l.serials.join(', ')}</Muted> : null}
                </View>
              ))}
              {r.reason ? <View style={{ marginTop: 10 }}><KV label="Reason" value={r.reason} /></View> : null}
            </Card>

            <SectionCard icon="cash-outline" tone="ok" title="Money">
              <KV label="Items worth" value={money(r.value_amount)} />
              <KV label="Taken off what the customer owed" value={money(r.credit_amount)} />
              <KV label="Paid back" value={r.refund_amount > 0 ? `${money(r.refund_amount)} · ${methodLabel(r.refund_method ?? 'other')}` : money(0)} strong />
            </SectionCard>

            <Button title={`Invoice ${r.invoices?.invoice_number ?? ''}`} icon="document-outline" kind="secondary" onPress={() => router.push({ pathname: '/invoices/[id]', params: { id: r.invoice_id } })} />
            <Button title="Customer" icon="person-outline" kind="secondary" onPress={() => router.push({ pathname: '/customers/[id]', params: { id: r.customer_id } })} />
            {canWrite(role) && lines.some((l) => !l.restock) && r.status === 'done' ? (
              <Button title="Open a warranty claim" icon="construct-outline" kind="secondary" onPress={() => router.push('/claims/new')} />
            ) : null}
            {canManage(role) && r.status === 'done' ? (
              voiding ? (
                <View style={{ borderWidth: 1, borderColor: '#FECACA', borderRadius: 14, padding: 14, marginVertical: 12 }}>
                  <T v="bodyStrong" style={{ marginBottom: 4 }}>Void this return?</T>
                  <Muted style={{ marginBottom: 8 }}>Use this only for a return entered by mistake. The stock, serial numbers and the customer's balance go back as before. A refund already paid is not undone here.</Muted>
                  <Field label="Reason" value={reason} onChangeText={setReason} placeholder="For example entered twice" />
                  <Row>
                    <Button title="Keep it" kind="secondary" compact onPress={() => { setVoiding(false); setReason(''); }} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                    <Button title="Void" kind="danger" compact disabled={!reason.trim()} loading={voidIt.isPending} onPress={() => voidIt.mutate()} style={{ flex: 1, marginBottom: 0 }} />
                  </Row>
                </View>
              ) : <Button title="Void this return" icon="close-circle-outline" kind="danger" onPress={() => setVoiding(true)} />
            ) : null}
          </>
        ) : <Empty icon="arrow-undo-outline" text="Return not found." />}
      </QueryState>
    </Screen>
  );
}
