import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate, todayISO } from '../../src/lib/dates';
import { INVOICE_BADGE, invoiceError, InvoiceState, invoiceState, invoiceTotals, owedCents, paidCents } from '../../src/lib/invoices';
import { formatMoney, fromCents } from '../../src/lib/money';
import { canWrite, Invoice } from '../../src/lib/types';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Badge, Chips, Empty, IconBubble, ListItem, Money, Muted, QueryState, T, Tone } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

const ICON_TONE: Record<InvoiceState, Tone> = { draft: 'muted', unpaid: 'warn', partial: 'info', overdue: 'danger', paid: 'ok', cancelled: 'muted' };

export default function Invoices() {
  const router = useRouter();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const today = todayISO();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | InvoiceState>('all');
  const list = useQuery({
    queryKey: ['invoices', bid],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Invoice[],
  });
  const all = list.data ?? [];
  const totals = invoiceTotals(all, today);
  const q = search.trim().toLowerCase();
  const inFilter = (i: Invoice, f: typeof filter) => f === 'all' || invoiceState(i, today) === f || (f === 'unpaid' && i.status === 'sent');
  const filtered = all.filter((i) => inFilter(i, filter) && (!q || i.invoice_number.toLowerCase().includes(q) || (i.customers?.customer_name ?? '').toLowerCase().includes(q)));
  const option = (value: typeof filter, label: string) => ({ value, label, count: all.filter((i) => inFilter(i, value)).length });

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={filtered} keyExtractor={(i) => i.id}
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <ListHero label="Customers owe you" value={list.data ? formatMoney(fromCents(totals.owedCents), currency) : null}
            note={list.data ? `${totals.unpaid} unpaid${totals.overdue ? `, ${totals.overdue} overdue` : ''}` : undefined}
            action={canWrite(role) && 'New invoice'} onAction={() => router.push('/invoices/form')} />
          <ListItem title="Money received" subtitle="See what customers paid, by day and month" left={<IconBubble icon="trending-up-outline" tone="ok" size={44} />} onPress={() => router.push('/income')} />
          <SearchBar value={search} onChange={setSearch} placeholder="Invoice or customer" />
          <Chips value={filter} onChange={setFilter}
            options={[option('all', 'All'), option('unpaid', 'Unpaid'), option('partial', 'Partly paid'), option('overdue', 'Overdue'), option('paid', 'Paid'), option('draft', 'Draft'), option('cancelled', 'Cancelled')]} />
          <QueryState isLoading={list.isLoading} error={list.error ? new Error(invoiceError((list.error as Error).message)) : null} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="receipt-outline" title={all.length ? 'No matches' : 'No invoices yet'}
          text={all.length ? 'Try a different search or filter.' : 'Create an invoice for a customer and share it as a PDF.'}
          action={!all.length && canWrite(role) ? 'New invoice' : undefined} onAction={() => router.push('/invoices/form')} />
      )}
      renderItem={({ item: i }) => {
        const state = invoiceState(i, today);
        const badge = INVOICE_BADGE[state];
        return (
          <ListItem title={i.customers?.customer_name ?? 'Customer'}
            subtitle={`${i.invoice_number} · ${i.paid_on ? `paid ${formatDate(i.paid_on)}` : `due ${formatDate(i.due_date)}`}`}
            left={<IconBubble icon="receipt-outline" tone={ICON_TONE[state]} size={46} />}
            right={<>
              <Money color={state === 'cancelled' ? colors.muted : undefined} style={state === 'cancelled' ? { textDecorationLine: 'line-through' } : undefined}>{formatMoney(i.total_amount, currency)}</Money>
              <View style={{ marginTop: 4 }}><Badge text={badge.text} tone={badge.tone} /></View>
            </>}
            meta={state === 'partial' || (state === 'overdue' && paidCents(i) > 0) ? <Muted>Owes <T v="smallStrong" color={colors.danger}>{formatMoney(fromCents(owedCents(i)), currency)}</T></Muted> : null}
            onPress={() => router.push({ pathname: '/invoices/[id]', params: { id: i.id } })} />
        );
      }}
    />
  );
}
