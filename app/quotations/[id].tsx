import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatMoney } from '../../src/lib/money';
import { quotationHtml } from '../../src/lib/quotationHtml';
import { useSharePdf } from '../../src/lib/useSharePdf';
import { confirmAction } from '../../src/lib/confirm';
import { formatDate } from '../../src/lib/dates';
import { canManage, canWrite, Quotation, QuotationItem, QuotationStatus, statusTone } from '../../src/lib/types';
import { showAlert } from '../../src/lib/alert';
import { DocumentDetails } from '../../src/components/DocumentDetails';
import { ListHero } from '../../src/components/heroes';
import { Button, Muted, QueryState, Screen } from '../../src/components/ui';

export default function QuotationDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { currency, role } = useBusiness();
  const quote = useQuery({
    queryKey: ['quotation', id],
    queryFn: async () => unwrap(await supabase.from('quotations').select('*, customers(customer_name, phone, email, address)').eq('id', id).single()) as unknown as Quotation,
  });
  const items = useQuery({
    queryKey: ['quotation-items', id],
    queryFn: async () => unwrap(await supabase.from('quotation_items').select('*').eq('quotation_id', id)) as unknown as QuotationItem[],
  });

  // The invoice made from this quotation, if any. Ignored when invoices are not set up yet.
  const invoice = useQuery({
    queryKey: ['quotation-invoice', id],
    queryFn: async () => (await supabase.from('invoices').select('id, invoice_number').eq('quotation_id', id).neq('status', 'cancelled').maybeSingle()).data as { id: string; invoice_number: string } | null,
  });

  const setStatus = useMutation({
    mutationFn: async (s: QuotationStatus) => unwrap(await supabase.rpc('set_quotation_status', { p_quotation: id, p_status: s })),
    onSuccess: () => qc.invalidateQueries(),
    onError: (e: Error) => showAlert('Could not update status', e.message),
  });
  const share = useSharePdf({
    build: (business, design) => {
      if (!quote.data || !items.data) throw new Error('The quotation is still loading');
      return { html: quotationHtml(business, quote.data, items.data, design), name: `Quotation ${quote.data.quotation_number}` };
    },
    onShared: () => {
      // After sharing a draft, offer to mark it as sent.
      if (quote.data?.status === 'draft' && canWrite(role)) {
        confirmAction('Mark as sent?', 'Did you send this quotation to the customer?', 'Yes, mark as sent', () => setStatus.mutate('sent'), false);
      }
    },
  });
  const del = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('delete_quotation', { p_quotation: id })),
    onSuccess: async () => { await qc.invalidateQueries(); router.back(); },
    onError: (e: Error) => showAlert('Cannot delete', e.message),
  });

  const q = quote.data;
  const w = canWrite(role);
  return (
    <Screen hero={<ListHero label={q?.quotation_number ?? 'Quotation'} value={q ? formatMoney(q.total_amount, currency) : null} note={q ? `Valid until ${formatDate(q.valid_until)}` : undefined} />}>
      <QueryState isLoading={quote.isLoading || items.isLoading} error={quote.error || items.error}>
        {q ? (
          <>
            <DocumentDetails onCustomer={() => router.push({ pathname: '/customers/[id]', params: { id: q.customer_id } })} customer={q.customers} badge={{ text: q.status.charAt(0).toUpperCase() + q.status.slice(1), tone: statusTone(q.status) }} items={items.data ?? []}
              dates={[['Quotation date', formatDate(q.quotation_date)], ['Valid until', formatDate(q.valid_until)]]}
              subtotal={q.subtotal} discount={q.discount_amount} total={q.total_amount} terms={q.terms_conditions} notes={q.notes} />

            <Button title="Share as PDF" icon="share-outline" kind="accent" onPress={() => share.mutate()} loading={share.isPending} />
            {invoice.data ? (
              <Button title={`Open invoice ${invoice.data.invoice_number}`} icon="receipt-outline" onPress={() => router.push({ pathname: '/invoices/[id]', params: { id: invoice.data!.id } })} />
            ) : w && invoice.isSuccess && (q.status === 'sent' || q.status === 'accepted') ? (
              <Button title="Create invoice" icon="receipt-outline" onPress={() => router.push({ pathname: '/invoices/form', params: { quotationId: id } })} />
            ) : null}
            {w && q.status === 'draft' ? (
              <View>
                <Button title="Edit draft" kind="secondary" onPress={() => router.push({ pathname: '/quotations/form', params: { id } })} />
                <Button title="Mark as sent" kind="secondary" onPress={() => setStatus.mutate('sent')} />
              </View>
            ) : null}
            {w && q.status === 'sent' ? (
              <View>
                <Button title="Customer accepted" kind="secondary" onPress={() => setStatus.mutate('accepted')} />
                <Button title="Customer rejected" kind="secondary" onPress={() => setStatus.mutate('rejected')} />
              </View>
            ) : null}
            {w && q.status === 'expired' ? <Button title="Reopen as draft (then edit validity)" kind="secondary" onPress={() => setStatus.mutate('draft')} /> : null}
            <Muted style={{ marginVertical: 6 }}>Accepting a quotation does not create an invoice by itself. Use Create invoice.</Muted>
            {canManage(role) ? <Button title="Delete quotation" kind="danger" onPress={() => confirmAction('Delete quotation?', 'This cannot be undone.', 'Delete', () => del.mutate())} /> : null}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
