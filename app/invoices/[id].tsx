import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { confirmAction } from '../../src/lib/confirm';
import { formatDate, todayISO } from '../../src/lib/dates';
import { INVOICE_BADGE, invoiceError, invoiceState, owedCents, paidCents } from '../../src/lib/invoices';
import { formatMoney, fromCents } from '../../src/lib/money';
import { invoiceHtml } from '../../src/lib/quotationHtml';
import { canManage, canWrite, Invoice, InvoicePayment, QuotationItem, SerialDetail } from '../../src/lib/types';
import { useSharePdf } from '../../src/lib/useSharePdf';
import { serialNotes } from '../../src/lib/scan';
import { SalesReturn } from '../../src/lib/returns';
import { DocumentDetails } from '../../src/components/DocumentDetails';
import { ListHero, SectionCard } from '../../src/components/heroes';
import { InvoicePaymentRow } from '../../src/components/InvoicePaymentRow';
import { ReceivePayment } from '../../src/components/ReceivePayment';
import { useToast } from '../../src/components/toast';
import { Badge, Button, Field, KV, ListItem, QueryState, Row, Screen, T } from '../../src/components/ui';
import { colors } from '../../src/theme';

export default function InvoiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { currency, role } = useBusiness();
  const [reversing, setReversing] = useState<InvoicePayment | null>(null);
  const [reason, setReason] = useState('');

  const invoice = useQuery({
    queryKey: ['invoice', id],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('id', id).single()) as unknown as Invoice,
  });
  const items = useQuery({
    queryKey: ['invoice-items', id],
    queryFn: async () => unwrap(await supabase.from('invoice_items').select('*').eq('invoice_id', id).order('line_no')) as unknown as QuotationItem[],
  });
  const payments = useQuery({
    queryKey: ['invoice-payments', id],
    queryFn: async () => unwrap(await supabase.from('invoice_payments').select('*').eq('invoice_id', id).order('created_at')) as unknown as InvoicePayment[],
  });
  // Serial numbers on this invoice. Empty until migration 012 has been run.
  const units = useQuery({
    queryKey: ['invoice-serials', id],
    queryFn: async () => ((await supabase.from('serial_details').select('*').eq('invoice_id', id)).data ?? []) as SerialDetail[],
  });
  // Returns on this invoice. Empty until migration 013 has been run.
  const returns = useQuery({
    queryKey: ['invoice-returns', id],
    queryFn: async () => ((await supabase.from('sales_returns').select('*, sales_return_items(*)').eq('invoice_id', id).order('created_at')).data ?? []) as unknown as SalesReturn[],
  });
  const i = invoice.data;
  const money = (cents: number) => formatMoney(fromCents(cents), currency);

  const onDone = async (message: string) => { toast.show(message); await qc.invalidateQueries(); };
  const setStatus = useMutation({
    mutationFn: async (s: 'sent' | 'cancelled') => { unwrap(await supabase.rpc('set_invoice_status', { p_invoice: id, p_status: s })); return s; },
    onSuccess: (s) => onDone(s === 'sent' ? 'Saved as credit' : 'Invoice cancelled'),
    onError: (e: Error) => showAlert('Could not update the invoice', invoiceError(e.message)),
  });
  const reverse = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('reverse_invoice_payment', { p_payment: reversing!.id, p_reason: reason.trim() })),
    onSuccess: () => { setReversing(null); setReason(''); return onDone('Payment reversed'); },
    onError: (e: Error) => showAlert('Could not reverse', e.message),
  });
  const del = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('delete_invoice', { p_invoice: id })),
    onSuccess: async () => { router.back(); await qc.invalidateQueries({ queryKey: ['invoices'] }); toast.show('Invoice deleted'); },
    onError: (e: Error) => showAlert('Cannot delete', e.message),
  });
  const share = useSharePdf({
    build: (business, design) => {
      if (!i || !items.data) throw new Error('The invoice is still loading');
      return { html: invoiceHtml(business, i, items.data, design, serialNotes(units.data ?? [])), name: `Invoice ${i.invoice_number}` };
    },
    onShared: () => {
      if (i?.status === 'draft' && canWrite(role)) {
        confirmAction('Did you give this invoice to the customer?', 'It will be saved as credit until you record a payment. It can no longer be edited.', 'Yes, save as credit', () => setStatus.mutate('sent'), false);
      }
    },
  });

  const today = todayISO();
  const state = i ? invoiceState(i, today) : 'draft';
  const write = canWrite(role);
  const manage = canManage(role);
  const busy = setStatus.isPending || del.isPending || reverse.isPending;
  const list = payments.data ?? [];
  const paid = i ? paidCents(i) : 0;
  return (
    <Screen hero={<ListHero label={i?.invoice_number ?? 'Invoice'} value={i ? formatMoney(i.total_amount, currency) : null}
      note={!i ? undefined : i.paid_on ? `Fully paid on ${formatDate(i.paid_on)}` : state === 'cancelled' ? 'This invoice is cancelled'
        : state === 'draft' ? 'Not given to the customer yet' : `Still owes ${money(owedCents(i))} · due ${formatDate(i.due_date)}`} />}>
      <QueryState isLoading={invoice.isLoading || items.isLoading} error={invoice.error || items.error}>
        {i ? (
          <>
            {/* The key starts the form again with the new balance after each payment. */}
            {write && (i.status === 'draft' || i.status === 'sent') ? <ReceivePayment key={`${i.status}${i.paid_amount}`} invoice={i} /> : null}

            {list.length ? (
              <SectionCard icon="time-outline" tone="info" title="Payments received">
                {list.map((p) => (
                  <InvoicePaymentRow key={p.id} payment={p} title={formatDate(p.paid_on)}
                    onReverse={manage && p.status === 'active' && p.payment_method !== 'return_credit' && !reversing ? () => setReversing(p) : undefined} />
                ))}
                {reversing ? (
                  <View style={{ borderWidth: 1, borderColor: '#FECACA', borderRadius: 14, padding: 14, marginVertical: 12 }}>
                    <T v="bodyStrong" style={{ marginBottom: 8 }}>Reverse {formatMoney(reversing.amount, currency)}?</T>
                    <Field label="Reason" value={reason} onChangeText={setReason} placeholder="For example cheque returned" />
                    <Row>
                      <Button title="Keep payment" kind="secondary" compact onPress={() => { setReversing(null); setReason(''); }} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                      <Button title="Reverse" kind="danger" compact disabled={!reason.trim()} loading={reverse.isPending} onPress={() => reverse.mutate()} style={{ flex: 1, marginBottom: 0 }} />
                    </Row>
                  </View>
                ) : null}
                <KV label="Total paid" value={money(paid)} color={colors.ok} />
                <KV label="Still owes" value={money(owedCents(i))} color={owedCents(i) ? colors.danger : undefined} strong />
              </SectionCard>
            ) : null}

            {(returns.data ?? []).length ? (
              <SectionCard icon="arrow-undo-outline" tone="danger" title="Returns">
                {(returns.data ?? []).map((r) => (
                  <ListItem key={r.id} onPress={() => router.push({ pathname: '/returns/[id]', params: { id: r.id } })}
                    title={`${r.return_number} · ${formatDate(r.return_date)}`}
                    subtitle={(r.sales_return_items ?? []).map((x) => `${x.quantity} × ${x.product_name}`).join(', ')}
                    right={r.status === 'void' ? <Badge text="Void" tone="muted" /> : <T v="bodyStrong">{formatMoney(r.value_amount, currency)}</T>} />
                ))}
              </SectionCard>
            ) : null}

            <DocumentDetails itemNotes={serialNotes(units.data ?? [])} customer={i.customers} badge={INVOICE_BADGE[state]} items={items.data ?? []}
              onCustomer={() => router.push({ pathname: '/customers/[id]', params: { id: i.customer_id } })}
              dates={[['Invoice date', formatDate(i.invoice_date)], ['Due date', formatDate(i.due_date)]]}
              subtotal={i.subtotal} discount={i.discount_amount} total={i.total_amount} terms={i.terms_conditions} notes={i.notes} />

            <Button title="Share as PDF" icon="share-outline" kind={write && state !== 'paid' && state !== 'cancelled' ? 'primary' : 'accent'} onPress={() => share.mutate()} loading={share.isPending} />
            {write && (i.status === 'sent' || i.status === 'paid') && returns.isSuccess ? (
              <Button title="Return items" icon="arrow-undo-outline" kind="secondary" disabled={busy} onPress={() => router.push({ pathname: '/returns/new', params: { invoice: i.id } })} />
            ) : null}
            {write && i.status === 'draft' ? (
              <Button title="Edit invoice" icon="create-outline" kind="secondary" disabled={busy} onPress={() => router.push({ pathname: '/invoices/form', params: { id } })} />
            ) : null}
            {manage && i.status === 'sent' && paid === 0 ? (
              <Button title="Cancel invoice" icon="close-circle-outline" kind="danger" disabled={busy}
                onPress={() => confirmAction('Cancel this invoice?', 'This cannot be undone. The invoice stays in the list as cancelled.', 'Cancel invoice', () => setStatus.mutate('cancelled'))} />
            ) : null}
            {manage && i.status === 'draft' ? (
              <Button title="Delete invoice" icon="trash-outline" kind="danger" disabled={busy}
                onPress={() => confirmAction('Delete this invoice?', 'This cannot be undone.', 'Delete', () => del.mutate())} />
            ) : null}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
