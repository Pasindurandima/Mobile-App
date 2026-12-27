import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../src/lib/supabase';
import { useBusiness } from '../src/context/BusinessContext';
import { formatDate, formatMonth, isValidISODate, localDateOf, monthStartISO, todayISO } from '../src/lib/dates';
import { formatMoney, toCents, fromCents } from '../src/lib/money';
import type { Payment, PurchaseBalance, Quotation, ShopBalance } from '../src/lib/types';
import { methodLabel } from '../src/lib/labels';
import { colors, space } from '../src/theme';
import { ListHero } from '../src/components/heroes';
import { Card, Chips, DateField, Empty, Money, Muted, Picker, QueryState, Row, Screen, T } from '../src/components/ui';

type Kind = 'daily' | 'monthly' | 'outstanding' | 'payments' | 'purchases' | 'quotes' | 'status' | 'profit';
type Range = 'all' | 'month' | 'year' | 'custom';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'daily', label: 'Daily purchases' }, { value: 'monthly', label: 'Monthly purchases' }, { value: 'outstanding', label: 'Supplier outstanding' },
  { value: 'payments', label: 'Payment history' }, { value: 'purchases', label: 'Purchase history' }, { value: 'quotes', label: 'Customer quotations' },
  { value: 'status', label: 'Quotation status' }, { value: 'profit', label: 'Sales profit (FIFO)' },
];
interface Line { key: string; title: string; sub?: string; amount: number; extra?: string }
interface ProfitRow {
  invoice_id: string; invoice_number: string; invoice_date: string; revenue: number; cogs: number; gross_profit: number;
  cost_status: 'recorded' | 'estimated' | 'missing';
}

function group<T>(rows: T[], keyOf: (r: T) => string, amountOf: (r: T) => number): Line[] {
  const m = new Map<string, { n: number; c: number }>();
  for (const r of rows) {
    const k = keyOf(r); const e = m.get(k) ?? { n: 0, c: 0 };
    e.n += 1; e.c += toCents(amountOf(r)); m.set(k, e);
  }
  return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([k, e]) => ({ key: k, title: k, sub: `${e.n} record${e.n === 1 ? '' : 's'}`, amount: fromCents(e.c) }));
}

const isReversed = (l: Line) => !!l.extra?.startsWith('Reversed');

export default function Reports() {
  const { business, currency } = useBusiness();
  const bid = business?.id ?? '';
  const [kind, setKind] = useState<Kind>('daily');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const purchases = useQuery({ queryKey: ['purchase-balances', bid], queryFn: async () => unwrap(await supabase.from('purchase_balances').select('*').eq('business_id', bid)) as unknown as (PurchaseBalance)[] });
  const shops = useQuery({ queryKey: ['shop-balances-all', bid], queryFn: async () => unwrap(await supabase.from('shop_balances').select('*').eq('business_id', bid)) as unknown as ShopBalance[] });
  const payments = useQuery({ queryKey: ['payments', bid], queryFn: async () => unwrap(await supabase.from('payments').select('*, shops(shop_name)').eq('business_id', bid).order('payment_date', { ascending: false })) as unknown as Payment[] });
  const quotes = useQuery({ queryKey: ['quotations', bid], queryFn: async () => unwrap(await supabase.from('quotations').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid)) as unknown as Quotation[] });
  const profit = useQuery({
    queryKey: ['fifo-invoice-costs', bid], enabled: kind === 'profit' && !!bid,
    queryFn: async () => unwrap(await supabase.from('fifo_invoice_costs').select('*').eq('business_id', bid).order('invoice_date', { ascending: false })) as unknown as ProfitRow[],
  });

  const inRange = (d: string) => (!isValidISODate(from) || d >= from) && (!isValidISODate(to) || d <= to);
  const names = useMemo(() => new Map((shops.data ?? []).map((s) => [s.shop_id, s.shop_name])), [shops.data]);

  const { lines, total, totalLabel } = useMemo(() => {
    const P = (purchases.data ?? []).filter((p) => inRange(p.purchase_date));
    const Pay = (payments.data ?? []).filter((p) => inRange(localDateOf(p.payment_date)));
    const Q = (quotes.data ?? []).filter((q) => inRange(q.quotation_date));
    const Profit = (profit.data ?? []).filter((p) => inRange(p.invoice_date));
    let lines: Line[] = []; let totalLabel = 'Total';
    switch (kind) {
      case 'daily': lines = group(P, (p) => p.purchase_date, (p) => Number(p.total_amount)).map((l) => ({ ...l, title: formatDate(l.key) })); totalLabel = 'Total purchases'; break;
      case 'monthly': lines = group(P, (p) => p.purchase_date.slice(0, 7), (p) => Number(p.total_amount)).map((l) => ({ ...l, title: formatMonth(l.key) })); totalLabel = 'Total purchases'; break;
      case 'outstanding':
        lines = (shops.data ?? []).filter((s) => Number(s.outstanding) > 0).sort((a, b) => Number(b.outstanding) - Number(a.outstanding))
          .map((s) => ({ key: s.shop_id, title: s.shop_name, sub: `Purchased ${formatMoney(s.total_purchased, currency)}`, amount: Number(s.outstanding) }));
        totalLabel = 'Total outstanding'; break;
      case 'payments':
        lines = Pay.map((p) => ({ key: p.id, title: p.shops?.shop_name ?? '', sub: `${formatDate(localDateOf(p.payment_date))} · ${methodLabel(p.payment_method)}`, amount: Number(p.amount), extra: p.status === 'reversed' ? 'Reversed (excluded from total)' : undefined }));
        totalLabel = 'Total paid (active)'; break;
      case 'purchases':
        lines = [...P].sort((a, b) => b.purchase_date.localeCompare(a.purchase_date)).map((p) => ({ key: p.purchase_id, title: `${names.get(p.shop_id) ?? ''} - ${p.invoice_number}`, sub: formatDate(p.purchase_date), amount: Number(p.total_amount), extra: `Outstanding ${formatMoney(p.outstanding, currency)}` }));
        totalLabel = 'Total purchases'; break;
      case 'quotes': lines = group(Q, (q) => q.customers?.customer_name ?? 'Unknown', (q) => Number(q.total_amount)); totalLabel = 'Total quoted'; break;
      case 'status': lines = group(Q, (q) => q.status.charAt(0).toUpperCase() + q.status.slice(1), (q) => Number(q.total_amount)); totalLabel = 'Total quoted'; break;
      case 'profit':
        lines = Profit.map((p) => ({
          key: p.invoice_id,
          title: p.invoice_number,
          sub: `${formatDate(p.invoice_date)} · Revenue ${formatMoney(p.revenue, currency)} · COGS ${formatMoney(p.cogs, currency)}`,
          amount: Number(p.gross_profit),
          extra: p.cost_status === 'estimated' ? 'Estimated cost' : p.cost_status === 'missing' ? 'Cost missing' : undefined,
        }));
        totalLabel = 'Gross profit';
        break;
    }
    const total = lines.filter((l) => !isReversed(l)).reduce((s, l) => s + toCents(l.amount), 0);
    return { lines, total: fromCents(total), totalLabel };
  }, [kind, from, to, purchases.data, shops.data, payments.data, quotes.data, profit.data, names, currency]);

  const largest = Math.max(0, ...lines.map((l) => l.amount));
  const monthFrom = monthStartISO();
  const yearFrom = `${todayISO().slice(0, 4)}-01-01`;
  const range: Range = !from && !to ? 'all' : !to && from === monthFrom ? 'month' : !to && from === yearFrom ? 'year' : 'custom';
  function pickRange(r: Range) {
    if (r === 'custom') return;
    setFrom(r === 'month' ? monthFrom : r === 'year' ? yearFrom : '');
    setTo('');
  }

  const loading = purchases.isLoading || shops.isLoading || payments.isLoading || quotes.isLoading || (kind === 'profit' && profit.isLoading);
  const err = purchases.error || shops.error || payments.error || quotes.error || (kind === 'profit' ? profit.error : null);
  return (
    <Screen hero={<ListHero label={totalLabel} value={loading || err ? null : formatMoney(total, currency)} note={loading || err ? undefined : `${lines.length} ${lines.length === 1 ? 'line' : 'lines'} in this report`} />}>
      <Card style={{ borderRadius: 22, padding: 18, paddingBottom: 6, marginBottom: space.lg }}>
        <Picker<Kind> label="Report" icon="bar-chart-outline" value={kind} onChange={setKind} options={KINDS} />
        {kind !== 'outstanding' ? (
          <>
            <Chips wrap value={range} onChange={pickRange} options={[{ value: 'all', label: 'All dates' }, { value: 'month', label: 'This month' }, { value: 'year', label: 'This year' }, ...(range === 'custom' ? [{ value: 'custom' as const, label: 'Custom' }] : [])]} />
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, marginRight: 8 }}><DateField label="From" value={from} onChange={setFrom} optional /></View>
              <View style={{ flex: 1 }}><DateField label="To" value={to} onChange={setTo} optional /></View>
            </Row>
          </>
        ) : null}
      </Card>
      <QueryState isLoading={loading} error={err} skeleton>
        {lines.length === 0 ? <Empty icon="bar-chart-outline" title="Nothing to show" text="There are no records for this report and these dates." /> : (
          <Card style={{ borderRadius: 22, paddingVertical: 6 }}>
            {lines.map((l, i) => (
              <View key={l.key} style={{ paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                <Row>
                  <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}><T v="bodyStrong">{l.title}</T>{l.sub ? <Muted>{l.sub}</Muted> : null}{l.extra ? <Muted>{l.extra}</Muted> : null}</View>
                  <Money color={isReversed(l) ? colors.muted : undefined} style={isReversed(l) ? { textDecorationLine: 'line-through' } : undefined}>{formatMoney(l.amount, currency)}</Money>
                </Row>
                {/* Length compared with the largest line. Not shown for plain lists of records. */}
                {kind !== 'payments' && kind !== 'purchases' && largest > 0 ? (
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceAlt, marginTop: 8, overflow: 'hidden' }}>
                    <View style={{ height: 6, borderRadius: 3, width: `${Math.max(2, Math.round((l.amount / largest) * 100))}%`, backgroundColor: kind === 'outstanding' ? colors.accent : colors.info }} />
                  </View>
                ) : null}
              </View>
            ))}
          </Card>
        )}
      </QueryState>
    </Screen>
  );
}
