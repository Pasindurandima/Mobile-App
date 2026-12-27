import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../src/lib/supabase';
import { useBusiness } from '../src/context/BusinessContext';
import { formatDate, formatMonth, isValidISODate, localDateOf, todayISO } from '../src/lib/dates';
import { Bucket, PaidOrder, Period, periodRange, ReceivedPayment, Refund, SOURCE_LABEL, summarizeIncome } from '../src/lib/income';
import { invoiceError, invoiceTotals } from '../src/lib/invoices';
import { methodLabel } from '../src/lib/labels';
import { formatMoney, fromCents, toCents } from '../src/lib/money';
import type { Invoice, Payment } from '../src/lib/types';
import { ListHero, SectionCard } from '../src/components/heroes';
import { Button, Card, Chips, DateField, Empty, IconBubble, ListItem, Money, Muted, QueryState, Row, Screen, SectionHeader, T } from '../src/components/ui';
import { colors, radii, space } from '../src/theme';

const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Today' }, { value: 'week', label: 'This week' }, { value: 'month', label: 'This month' },
  { value: 'last_month', label: 'Last month' }, { value: 'year', label: 'This year' }, { value: 'custom', label: 'Pick dates' },
];
const PAGE = 1000; // Supabase returns at most 1000 rows per request

/** All money received from customers, with totals for any period. */
export default function Income() {
  const router = useRouter();
  const { business, currency } = useBusiness();
  const bid = business?.id ?? '';
  const today = todayISO();
  const [period, setPeriod] = useState<Period>('month');
  const [from, setFrom] = useState(periodRange('month', today).from);
  const [to, setTo] = useState(today);
  const [showAll, setShowAll] = useState(false);
  const money = (cents: number) => formatMoney(fromCents(cents), currency);

  const received = useQuery({
    queryKey: ['income', bid],
    queryFn: async () => {
      const rows: ReceivedPayment[] = [];
      for (let start = 0; ; start += PAGE) {
        const page = unwrap(await supabase.from('invoice_payments')
          .select('id, amount, payment_method, paid_on, status, invoice_id, invoices(invoice_number, customer_id, customers(customer_name))')
          .eq('business_id', bid).order('paid_on', { ascending: false }).order('id').range(start, start + PAGE - 1)) as unknown as ReceivedPayment[];
        rows.push(...page);
        if (page.length < PAGE) return rows;
      }
    },
  });
  // Orders whose money arrived. Empty until migration 009 has been run.
  const orders = useQuery({
    queryKey: ['income-orders', bid],
    queryFn: async () => {
      const { data, error } = await supabase.from('online_orders').select('id, channel, order_number, payment_type, customer_name, payout_amount, payout_on').eq('business_id', bid).not('payout_on', 'is', null);
      return error ? [] : (data as PaidOrder[]);
    },
  });
  // Money paid back on returns. Empty until migration 013 has been run.
  const refunds = useQuery({
    queryKey: ['income-refunds', bid],
    queryFn: async () => {
      const { data, error } = await supabase.from('sales_returns').select('id, return_number, invoice_id, customer_id, return_date, refund_amount, refund_method, status, customers(customer_name)')
        .eq('business_id', bid).gt('refund_amount', 0);
      return error ? [] : (data as unknown as Refund[]);
    },
  });
  const supplierPayments = useQuery({
    queryKey: ['payments', bid],
    queryFn: async () => unwrap(await supabase.from('payments').select('*, shops(shop_name)').eq('business_id', bid).order('payment_date', { ascending: false })) as unknown as Payment[],
  });
  const invoices = useQuery({
    queryKey: ['invoices', bid],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Invoice[],
  });

  const range = period === 'custom' ? { from, to } : periodRange(period, today);
  const rangeOk = isValidISODate(range.from) && isValidISODate(range.to) && range.from <= range.to;
  const summary = useMemo(() => (received.data && rangeOk ? summarizeIncome(received.data, range, orders.data ?? [], refunds.data ?? []) : null), [received.data, orders.data, refunds.data, range.from, range.to, rangeOk]);
  const paidOutCents = (supplierPayments.data ?? [])
    .filter((p) => p.status === 'active' && rangeOk && localDateOf(p.payment_date) >= range.from && localDateOf(p.payment_date) <= range.to)
    .reduce((sum, p) => sum + toCents(p.amount), 0);
  const toCollect = invoiceTotals(invoices.data ?? [], today);
  const label = period === 'custom' ? `${formatDate(range.from)} to ${formatDate(range.to)}` : PERIODS.find((p) => p.value === period)!.label.toLowerCase();

  function choose(p: Period) {
    if (p === 'custom') { const r = period === 'custom' ? { from, to } : periodRange(period, today); setFrom(r.from); setTo(r.to); }
    setPeriod(p);
    setShowAll(false);
  }

  const error = received.error ? new Error(invoiceError((received.error as Error).message)) : null;
  const list = summary?.entries ?? [];
  return (
    <Screen refreshing={received.isRefetching} onRefresh={() => { received.refetch(); orders.refetch(); supplierPayments.refetch(); invoices.refetch(); }}
      hero={<ListHero label="Total received" value={summary ? money(summary.totalCents) : error || !rangeOk ? '-' : null}
        note={summary ? `${summary.count} payment${summary.count === 1 ? '' : 's'} ${period === 'custom' ? 'in these dates' : label}` : undefined} />}>
      <Card style={{ borderRadius: 22, padding: 14, paddingBottom: 2, marginBottom: space.lg }}>
        <Chips wrap value={period} onChange={choose} options={PERIODS} />
        {period === 'custom' ? (
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1, marginRight: 8 }}><DateField label="From" value={from} onChange={setFrom} maximumDate={today} /></View>
            <View style={{ flex: 1 }}><DateField label="To" value={to} onChange={setTo} maximumDate={today} error={rangeOk ? null : 'Pick a date after From'} /></View>
          </Row>
        ) : null}
      </Card>

      <QueryState isLoading={received.isLoading} error={error} skeleton onRetry={() => received.refetch()}>
        {summary ? (
          <>
            {summary.series.length > 1 ? (
              <SectionCard icon="bar-chart-outline" tone="ok" title={summary.series[0].key.length === 7 ? 'Each month' : 'Each day'} text="Tap a bar to see the amount">
                <BarChart series={summary.series} money={money} />
              </SectionCard>
            ) : null}

            <SectionCard icon="swap-vertical-outline" title="Money in and out" text={`For ${label}`}>
              <Flow icon="arrow-down" tone="ok" label="Money received" value={money(summary.totalCents)} color={colors.ok} />
              <Flow icon="arrow-up" tone="danger" label="Paid to suppliers" value={supplierPayments.data ? money(paidOutCents) : '...'} color={colors.danger} />
              <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 10 }} />
              <Row>
                <T v="bodyStrong">Difference</T>
                <Money big color={summary.totalCents - paidOutCents < 0 ? colors.danger : colors.text}>
                  {supplierPayments.data ? `${summary.totalCents - paidOutCents < 0 ? '-' : ''}${money(Math.abs(summary.totalCents - paidOutCents))}` : '...'}
                </Money>
              </Row>
              <Muted style={{ marginTop: 6 }}>Only payments recorded in this app are counted.</Muted>
            </SectionCard>

            {invoices.data ? (
              <ListItem title="Still to collect" subtitle={`${toCollect.unpaid} unpaid invoice${toCollect.unpaid === 1 ? '' : 's'}${toCollect.overdue ? `, ${toCollect.overdue} overdue` : ''}`}
                left={<IconBubble icon="hourglass-outline" tone="warn" size={44} />} right={<Money color={toCollect.owedCents ? colors.danger : undefined}>{money(toCollect.owedCents)}</Money>}
                onPress={() => router.push('/invoices')} style={{ marginBottom: space.lg }} />
            ) : null}

            {summary.bySource.length > 1 ? (
              <SectionCard icon="git-merge-outline" tone="info" title="Where it came from">
                {summary.bySource.map((s) => <Share key={s.source} label={SOURCE_LABEL[s.source]} cents={s.cents} total={summary.totalCents} money={money} />)}
              </SectionCard>
            ) : null}

            {summary.byMethod.length ? (
              <SectionCard icon="wallet-outline" tone="info" title="How customers paid invoices">
                {summary.byMethod.map((m) => <Share key={m.method} label={methodLabel(m.method)} cents={m.cents} total={summary.byMethod.reduce((n, m) => n + m.cents, 0)} money={money} />)}
              </SectionCard>
            ) : null}

            {summary.byCustomer.length ? (
              <SectionCard icon="people-outline" tone="accent" title="Top customers">
                {summary.byCustomer.slice(0, 5).map((c) => (
                  <Pressable key={c.id} onPress={() => router.push({ pathname: '/customers/[id]', params: { id: c.id } })} accessibilityRole="button" accessibilityLabel={`Open ${c.name}`}>
                    <Share label={c.name} cents={c.cents} total={summary.byCustomer.reduce((n, x) => n + x.cents, 0)} money={money} />
                  </Pressable>
                ))}
              </SectionCard>
            ) : null}

            <SectionHeader title="Payments" />
            {list.length === 0 ? <Card><Empty icon="cash-outline" title="Nothing received" text={`No money was recorded ${period === 'custom' ? 'in these dates' : label}.`} /></Card> : (
              <>
                {(showAll ? list : list.slice(0, 20)).map((e) => (
                  <ListItem key={`${e.source}${e.id}`} title={e.title}
                    subtitle={`${formatDate(e.date)} · ${e.method ? methodLabel(e.method) : SOURCE_LABEL[e.source]} · ${e.detail}`}
                    left={<IconBubble icon={e.cents < 0 ? 'arrow-undo-outline' : e.source === 'invoice' ? 'arrow-down' : 'cart-outline'} tone={e.cents < 0 ? 'danger' : 'ok'} size={44} />}
                    right={<Money color={e.cents < 0 ? colors.danger : colors.ok}>{money(e.cents)}</Money>}
                    onPress={() => router.push('invoice' in e.link ? { pathname: '/invoices/[id]', params: { id: e.link.invoice } } : { pathname: '/orders/[id]', params: { id: e.link.order } })} />
                ))}
                {!showAll && list.length > 20 ? <Button title={`Show all ${list.length} payments`} kind="secondary" onPress={() => setShowAll(true)} /> : null}
              </>
            )}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}

function Flow({ icon, tone, label, value, color }: { icon: 'arrow-down' | 'arrow-up'; tone: 'ok' | 'danger'; label: string; value: string; color: string }) {
  return (
    <Row style={{ paddingVertical: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
        <IconBubble icon={icon} tone={tone} size={34} />
        <T style={{ marginLeft: 10, flex: 1 }}>{label}</T>
      </View>
      <Money color={color}>{value}</Money>
    </Row>
  );
}

/** A name, its amount and share, with a bar. One colour: the bars show size, not identity. */
function Share({ label, cents, total, money }: { label: string; cents: number; total: number; money: (c: number) => string }) {
  const pct = total ? Math.round((cents / total) * 100) : 0;
  return (
    <View style={{ paddingVertical: 8 }} accessibilityLabel={`${label}: ${money(cents)}, ${pct}%`}>
      <Row>
        <T numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>{label}</T>
        <T v="bodyStrong">{money(cents)}</T>
        <Muted style={{ width: 44, textAlign: 'right' }}>{pct}%</Muted>
      </Row>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceAlt, marginTop: 6, overflow: 'hidden' }}>
        <View style={{ height: 6, borderRadius: 3, width: `${Math.max(pct, 1)}%`, backgroundColor: colors.ok }} />
      </View>
    </View>
  );
}

/** Column per day or month. Tapping a column shows its date and amount above the chart. */
function BarChart({ series, money }: { series: Bucket[]; money: (c: number) => string }) {
  const max = Math.max(...series.map((b) => b.cents));
  const best = series.reduce((a, b) => (b.cents > a.cents ? b : a), series[0]);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = series.find((b) => b.key === picked) ?? best;
  const name = (b: Bucket) => (b.key.length === 7 ? formatMonth(b.key) : formatDate(b.key));
  const H = 120;
  const marks = [0, Math.floor((series.length - 1) / 2), series.length - 1];
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: 10 }}>
        <Muted>{picked ? name(shown) : max ? `Best: ${name(best)}` : 'Nothing received yet'}</Muted>
        <T v="bodyStrong" style={{ marginLeft: 8 }}>{max ? money(shown.cents) : ''}</T>
      </View>
      <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end', gap: 2, borderBottomWidth: 1, borderBottomColor: colors.borderStrong }}>
        {series.map((b) => {
          const h = max ? Math.round((b.cents / max) * (H - 6)) : 0;
          const on = b.key === shown.key && max > 0;
          return (
            <Pressable key={b.key} onPress={() => setPicked(b.key)} accessibilityRole="button" accessibilityLabel={`${name(b)}: ${money(b.cents)}`}
              style={{ flex: 1, height: H, justifyContent: 'flex-end' }}>
              {/* Rounded on top only, standing on the baseline. A day with no money shows no bar. */}
              {h > 0 ? <View style={{ height: Math.max(h, 3), borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: on ? colors.primary : colors.ok }} /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 6 }}>
        {series.map((b, i) => (
          <View key={b.key} style={{ flex: 1, alignItems: 'center', overflow: 'visible' }}>
            {marks.includes(i) ? <Muted numberOfLines={1} style={{ fontSize: 11, width: 40, textAlign: 'center' }}>{b.label}</Muted> : null}
          </View>
        ))}
      </View>
    </View>
  );
}
