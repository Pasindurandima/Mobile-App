import React from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate, todayISO } from '../../src/lib/dates';
import { INVOICE_BADGE, invoiceError, invoiceState, invoiceTotals, owedCents } from '../../src/lib/invoices';
import { formatMoney, fromCents } from '../../src/lib/money';
import { canWrite, Customer, Invoice, InvoicePayment, Quotation, SerialDetail, statusTone } from '../../src/lib/types';
import { useContact } from '../../src/lib/useContact';
import { warrantyText } from '../../src/lib/scan';
import { warrantyTone } from '../../src/components/SerialCard';
import { CLAIM_STATUS, WarrantyClaim } from '../../src/lib/claims';
import { SalesReturn } from '../../src/lib/returns';
import { ListHero, SectionCard } from '../../src/components/heroes';
import { InvoicePaymentRow } from '../../src/components/InvoicePaymentRow';
import { Avatar, Badge, Button, Card, Divider, Empty, IconAction, IconBubble, KV, ListItem, Money, Muted, QueryState, Row, Screen, SectionHeader, T } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

type CustomerPayment = InvoicePayment & { invoices: { invoice_number: string } };

/** Everything about one customer: what they owe, their invoices, the money they gave, and their quotations. */
export default function CustomerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const contact = useContact();
  const { business, currency, role } = useBusiness();
  const write = canWrite(role);
  const today = todayISO();

  const customer = useQuery({ queryKey: ['customer', id], queryFn: async () => unwrap(await supabase.from('customers').select('*').eq('id', id).single()) as unknown as Customer });
  const invoices = useQuery({
    queryKey: ['customer-invoices', id],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*').eq('customer_id', id).order('invoice_date', { ascending: false }).order('created_at', { ascending: false })) as unknown as Invoice[],
  });
  const payments = useQuery({
    queryKey: ['customer-payments', id],
    queryFn: async () => unwrap(await supabase.from('invoice_payments').select('*, invoices!inner(invoice_number, customer_id)').eq('invoices.customer_id', id).order('paid_on', { ascending: false }).order('created_at', { ascending: false })) as unknown as CustomerPayment[],
  });
  // Units sold to this customer, with their warranty. Empty until migration 012 has been run.
  const units = useQuery({
    queryKey: ['customer-serials', id],
    queryFn: async () => ((await supabase.from('serial_details').select('*').eq('customer_id', id).eq('state', 'sold').order('sold_on', { ascending: false })).data ?? []) as SerialDetail[],
  });
  // Claims and returns of this customer. Empty until migration 013 has been run.
  const claims = useQuery({
    queryKey: ['customer-claims', id],
    queryFn: async () => ((await supabase.from('warranty_claims').select('*').eq('customer_id', id).order('received_on', { ascending: false })).data ?? []) as WarrantyClaim[],
  });
  const returns = useQuery({
    queryKey: ['customer-returns', id],
    queryFn: async () => ((await supabase.from('sales_returns').select('*, sales_return_items(product_name, quantity)').eq('customer_id', id).order('return_date', { ascending: false })).data ?? []) as unknown as SalesReturn[],
  });
  const quotations = useQuery({
    queryKey: ['customer-quotations', id],
    queryFn: async () => unwrap(await supabase.from('quotations').select('*').eq('customer_id', id).order('created_at', { ascending: false })) as unknown as Quotation[],
  });

  const c = customer.data;
  const all = invoices.data ?? [];
  const totals = invoiceTotals(all, today);
  const money = (cents: number) => formatMoney(fromCents(cents), currency);
  const open = all.filter((i) => owedCents(i) > 0);
  const refetchAll = () => { customer.refetch(); invoices.refetch(); payments.refetch(); quotations.refetch(); };
  const problem = invoices.error || payments.error;

  function remind() {
    if (!c) return;
    const lines = open.map((i) => `${i.invoice_number}: ${money(owedCents(i))} (due ${formatDate(i.due_date)})`);
    contact.whatsApp(c.phone, `Hello ${c.customer_name}, this is a reminder from ${business?.business_name ?? ''}.\nAmount to pay: ${money(totals.owedCents)}\n${lines.join('\n')}\nThank you.`);
  }

  return (
    <Screen refreshing={customer.isRefetching} onRefresh={refetchAll}
      hero={<ListHero label="Owes you" value={invoices.data ? money(totals.owedCents) : problem ? '-' : null}
        note={invoices.data ? (totals.unpaid ? `${totals.unpaid} unpaid invoice${totals.unpaid === 1 ? '' : 's'}${totals.overdue ? `, ${totals.overdue} overdue` : ''}` : 'Nothing to pay') : undefined} />}>
      <QueryState isLoading={customer.isLoading} error={customer.error} skeleton onRetry={refetchAll}>
        {c ? (
          <>
            <Card style={{ borderRadius: 22, padding: 18, marginBottom: space.lg }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Avatar name={c.customer_name} size={52} />
                <View style={{ flex: 1, minWidth: 0, marginLeft: space.md }}>
                  <T v="title">{c.customer_name}</T>
                  <Muted>{c.phone ?? 'No phone number saved'}</Muted>
                  {c.email ? <Muted numberOfLines={1}>{c.email}</Muted> : null}
                  {c.address ? <Muted>{c.address}</Muted> : null}
                </View>
              </View>
              {c.notes ? <Muted style={{ marginTop: space.sm }}>{c.notes}</Muted> : null}
              <Divider style={{ marginVertical: space.md }} />
              <Row>
                <IconAction icon="call-outline" label="Call" tone="info" onPress={() => contact.call(c.phone)} />
                <IconAction icon="logo-whatsapp" label="WhatsApp" tone="ok" onPress={() => contact.whatsApp(c.phone)} />
                {totals.owedCents > 0 ? <IconAction icon="notifications-outline" label="Remind" tone="warn" onPress={remind} /> : null}
                {write ? <IconAction icon="create-outline" label="Edit" tone="muted" onPress={() => router.push({ pathname: '/customers/form', params: { id } })} /> : null}
              </Row>
            </Card>

            {write ? (
              <Row style={{ marginBottom: space.sm }}>
                <Button title="New invoice" icon="receipt-outline" kind="accent" onPress={() => router.push({ pathname: '/invoices/form', params: { customerId: id } })} style={{ flex: 1, marginRight: 8, paddingHorizontal: 8 }} />
                <Button title="Quotation" icon="document-text-outline" kind="secondary" onPress={() => router.push({ pathname: '/quotations/form', params: { customerId: id } })} style={{ flex: 1, paddingHorizontal: 8 }} />
              </Row>
            ) : null}

            <QueryState isLoading={invoices.isLoading || payments.isLoading} error={problem ? new Error(invoiceError((problem as Error).message)) : null} skeleton onRetry={refetchAll}>
              <SectionCard icon="stats-chart-outline" title="Summary">
                <KV label="Total sold" value={money(totals.soldCents)} />
                <KV label="Total paid" value={money(totals.paidCents)} color={colors.ok} />
                <KV label="Still owes" value={money(totals.owedCents)} color={totals.owedCents ? colors.danger : undefined} strong />
              </SectionCard>

              <SectionHeader title="Invoices" />
              {all.length === 0 ? <Card><Empty icon="receipt-outline" text="No invoices for this customer yet." /></Card> : all.map((i) => {
                const badge = INVOICE_BADGE[invoiceState(i, today)];
                const owes = owedCents(i);
                return (
                  <ListItem key={i.id} title={i.invoice_number} subtitle={formatDate(i.invoice_date)} left={<IconBubble icon="receipt-outline" tone={badge.tone} size={44} />}
                    meta={owes ? <Muted>Owes <T v="smallStrong" color={colors.danger}>{money(owes)}</T></Muted> : null}
                    right={<><Money>{formatMoney(i.total_amount, currency)}</Money><View style={{ marginTop: 4 }}><Badge text={badge.text} tone={badge.tone} /></View></>}
                    onPress={() => router.push({ pathname: '/invoices/[id]', params: { id: i.id } })} />
                );
              })}

              {payments.data?.length ? (
                <View style={{ marginTop: space.lg }}>
                  <SectionCard icon="cash-outline" tone="ok" title="Money received">
                    {payments.data.map((p) => <InvoicePaymentRow key={p.id} payment={p} title={`${formatDate(p.paid_on)} · ${p.invoices.invoice_number}`} />)}
                  </SectionCard>
                </View>
              ) : null}
            </QueryState>

            {units.data?.length ? (
              <View style={{ marginTop: space.lg }}>
                <SectionCard icon="shield-checkmark-outline" tone="ok" title="Serial numbers and warranty" text={`${units.data.length} unit${units.data.length === 1 ? '' : 's'}`}>
                  {units.data.map((u, n) => {
                    const tone = warrantyTone(u.warranty_until);
                    return (
                      <Pressable key={u.id} onPress={() => router.push({ pathname: '/warranty', params: { serial: u.serial } })} accessibilityRole="button" accessibilityLabel={`${u.product_name}, serial ${u.serial}`}
                        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: n ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
                        <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                          <T v="bodyStrong" numberOfLines={1}>{u.product_name}</T>
                          <Muted numberOfLines={1}>S/N {u.serial} · {formatDate(u.sold_on)}</Muted>
                        </View>
                        <Badge text={warrantyText(u.warranty_until, today)} tone={tone} />
                      </Pressable>
                    );
                  })}
                </SectionCard>
              </View>
            ) : null}

            {claims.data?.length ? (
              <View style={{ marginTop: space.lg }}>
                <SectionCard icon="construct-outline" tone="warn" title="Warranty claims" text={`${claims.data.filter((c) => c.status !== 'closed').length} open`}>
                  {claims.data.map((c) => (
                    <ListItem key={c.id} title={`${c.claim_number} · ${c.product_name}`} subtitle={`${formatDate(c.received_on)} · ${c.problem}`}
                      right={<Badge text={CLAIM_STATUS[c.status].text} tone={CLAIM_STATUS[c.status].tone} />} onPress={() => router.push({ pathname: '/claims/[id]', params: { id: c.id } })} />
                  ))}
                </SectionCard>
              </View>
            ) : null}

            {returns.data?.length ? (
              <View style={{ marginTop: space.lg }}>
                <SectionCard icon="arrow-undo-outline" tone="danger" title="Returns">
                  {returns.data.map((r) => (
                    <ListItem key={r.id} title={`${r.return_number} · ${formatDate(r.return_date)}`} subtitle={(r.sales_return_items ?? []).map((x) => `${x.quantity} × ${x.product_name}`).join(', ')}
                      right={r.status === 'void' ? <Badge text="Void" tone="muted" /> : <Money>{formatMoney(r.value_amount, currency)}</Money>} onPress={() => router.push({ pathname: '/returns/[id]', params: { id: r.id } })} />
                  ))}
                </SectionCard>
              </View>
            ) : null}

            {quotations.data?.length ? (
              <>
                <SectionHeader title="Quotations" />
                {quotations.data.map((q) => (
                  <ListItem key={q.id} title={q.quotation_number} subtitle={formatDate(q.quotation_date)} left={<IconBubble icon="document-text-outline" tone="info" size={44} />}
                    right={<><Money>{formatMoney(q.total_amount, currency)}</Money><View style={{ marginTop: 4 }}><Badge text={q.status.charAt(0).toUpperCase() + q.status.slice(1)} tone={statusTone(q.status)} /></View></>}
                    onPress={() => router.push({ pathname: '/quotations/[id]', params: { id: q.id } })} />
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
