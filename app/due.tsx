import React, { useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../src/lib/supabase';
import { useBusiness } from '../src/context/BusinessContext';
import { CalendarEntry, EntryKind, fromInvoice, fromPurchase, groupByDay, openTotals } from '../src/lib/calendar';
import { formatMoney, fromCents } from '../src/lib/money';
import { todayISO } from '../src/lib/dates';
import { addMonths, DUE_STATUS, DueStatus } from '../src/lib/due';
import { canWrite, Invoice, PurchaseBalance, ShopBalance } from '../src/lib/types';
import { useActivity } from '../src/lib/useActivity';
import { DayList, EntryCard, MonthCard, SECTION_ORDER } from '../src/components/PaymentCalendar';
import { HeroBand, SearchBar } from '../src/components/heroes';
import { onHero } from '../src/components/BrandHero';
import { Button, Card, Chips, Empty, Muted, QueryState, Row, Segmented, T } from '../src/components/ui';
import { colors, fonts, space } from '../src/theme';

type Filter = 'open' | 'nodate' | DueStatus;

/** Everything to pay suppliers and to collect from customers, as a list or a month calendar. */
export default function DueCalendar() {
  const params = useLocalSearchParams<{ status?: string }>();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const today = todayISO();
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [kind, setKind] = useState<'all' | EntryKind>('all');
  const [filter, setFilter] = useState<Filter>(params.status === 'nodate' ? 'nodate' : SECTION_ORDER.includes(params.status as DueStatus) ? (params.status as DueStatus) : 'open');
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState<string>(today);

  const purchases = useQuery({
    queryKey: ['purchase-balances', bid],
    queryFn: async () =>
      unwrap(await supabase.from('purchase_balances').select('*').eq('business_id', bid).order('purchase_date', { ascending: false }).order('created_at', { ascending: false })) as unknown as PurchaseBalance[],
  });
  const shops = useQuery({
    queryKey: ['shop-balances-all', bid],
    queryFn: async () => unwrap(await supabase.from('shop_balances').select('*').eq('business_id', bid).order('shop_name')) as unknown as ShopBalance[],
  });
  // Customer invoices. Left out quietly until migration 007 has been run.
  const invoices = useQuery({
    queryKey: ['invoices', bid],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Invoice[],
  });

  const activity = useActivity(bid);
  const all: CalendarEntry[] = useMemo(() => {
    const names = new Map((shops.data ?? []).map((s) => [s.shop_id, s.shop_name]));
    const pay = (purchases.data ?? []).map((p) => fromPurchase(p, names.get(p.shop_id) ?? 'Supplier', today));
    const collect = (invoices.data ?? []).map((i) => fromInvoice(i, today)).filter((e): e is CalendarEntry => !!e);
    // Earliest due date first; no due date goes last.
    return [...pay, ...collect].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  }, [purchases.data, shops.data, invoices.data, today]);

  const q = search.trim().toLowerCase();
  const entries = all.filter((e) => (kind === 'all' || e.kind === kind) && (!q || e.name.toLowerCase().includes(q) || e.number.toLowerCase().includes(q)));
  const byDay = useMemo(() => groupByDay(entries), [entries]);
  const totals = openTotals(entries);
  const open = entries.filter((e) => e.outstandingCents > 0);
  const count = (s: DueStatus) => entries.filter((e) => e.status === s).length;
  const shown = filter === 'open' ? open : filter === 'nodate' ? open.filter((e) => !e.dueDate) : entries.filter((e) => e.status === filter);
  const sections = view === 'calendar' ? [] : filter === 'nodate'
    ? [{ key: 'nodate', title: 'No due date', data: shown }]
    : SECTION_ORDER.map((s) => ({ key: s as string, title: DUE_STATUS[s].label, data: shown.filter((e) => e.status === s) })).filter((s) => s.data.length);

  const error = purchases.error || shops.error;
  const loading = purchases.isLoading || shops.isLoading;
  const ready = !loading && !error;
  const refetch = () => { purchases.refetch(); shops.refetch(); invoices.refetch(); };
  const goMonth = (n: number) => { const next = addMonths(month, n); setMonth(next); setDay(next === today.slice(0, 7) ? today : `${next}-01`); };
  const jump = (d: string) => { setMonth(d.slice(0, 7)); setDay(d); };
  const money = (c: number) => formatMoney(fromCents(c), currency);

  return (
    <SectionList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }} keyboardShouldPersistTaps="handled"
      sections={ready ? sections : []} keyExtractor={(e) => `${e.kind}${e.id}`} stickySectionHeadersEnabled={false}
      refreshing={purchases.isRefetching} onRefresh={refetch}
      ListHeaderComponent={
        <View>
          <HeroBand>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, marginRight: space.md }}>
                <T v="small" color={onHero.soft}>To pay suppliers</T>
                <T color={onHero.text} style={{ fontFamily: fonts.heavy, fontSize: money(totals.payCents).length > 13 ? 16 : 20, lineHeight: 28 }}>{ready ? money(totals.payCents) : '...'}</T>
                <T v="small" color={totals.overduePay ? '#FCA5A5' : onHero.soft}>{ready ? (totals.overduePay ? `${money(totals.overduePayCents)} overdue` : 'Nothing overdue') : ' '}</T>
              </View>
              <View style={{ flex: 1 }}>
                <T v="small" color={onHero.soft}>To collect</T>
                <T color={onHero.text} style={{ fontFamily: fonts.heavy, fontSize: money(totals.collectCents).length > 13 ? 16 : 20, lineHeight: 28 }}>{ready ? money(totals.collectCents) : '...'}</T>
                <T v="small" color={totals.overdueCollect ? '#FCA5A5' : onHero.soft}>{ready ? (totals.overdueCollect ? `${money(totals.overdueCollectCents)} overdue` : 'Nothing overdue') : ' '}</T>
              </View>
            </Row>
          </HeroBand>
          <SearchBar value={search} onChange={setSearch} placeholder="Supplier, customer or number" />
          <Chips value={kind} onChange={setKind} options={[{ value: 'all' as const, label: 'All' }, { value: 'pay' as const, label: 'To pay' }, { value: 'collect' as const, label: 'To collect' }]} />
          <Segmented value={view} onChange={setView} options={[{ value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar' }]} />

          {ready && totals.noDueDate ? (
            <Card style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.warnBg, borderColor: '#FDE68A', borderRadius: 18 }}>
              <T v="small" style={{ flex: 1 }}>{totals.noDueDate} unpaid {totals.noDueDate === 1 ? 'record has' : 'records have'} no due date, so {totals.noDueDate === 1 ? 'it is' : 'they are'} not on the calendar.</T>
              <Button title="Show" kind="secondary" compact onPress={() => { setView('list'); setFilter('nodate'); }} style={{ marginTop: 0, marginBottom: 0, marginLeft: 8 }} />
            </Card>
          ) : null}

          {view === 'list' ? (
            <Chips<Filter> value={filter} onChange={setFilter} options={[
              { value: 'open', label: 'All unpaid', count: ready ? open.length : undefined },
              ...SECTION_ORDER.map((s) => ({ value: s, label: DUE_STATUS[s].label, count: ready ? count(s) : undefined })),
              { value: 'nodate', label: 'No due date', count: ready ? totals.noDueDate : undefined },
            ]} />
          ) : ready ? (
            <>
              <MonthCard month={month} day={day} today={today} byDay={byDay} activity={activity.days} entries={entries} currency={currency} onDay={setDay} onMonth={goMonth} onToday={() => jump(today)} />
              <DayList day={day} today={today} entries={byDay.get(day) ?? []} activity={activity.days.get(day) ?? []} all={entries} currency={currency} canPay={canWrite(role)} onJump={jump} />
            </>
          ) : null}
          <QueryState isLoading={loading} error={error} skeleton onRetry={refetch}>{null}</QueryState>
        </View>
      }
      renderSectionHeader={({ section }) => (
        <Row style={{ marginTop: space.sm, marginBottom: space.sm }}>
          <T v="h">{section.title}</T>
          <Muted>{money(section.data.reduce((n, e) => n + (e.outstandingCents || e.totalCents), 0))}</Muted>
        </Row>
      )}
      ListEmptyComponent={!ready || view === 'calendar' ? undefined : <Empty icon="checkmark-done-outline" title="Nothing here" text="Nothing matches this view." />}
      renderItem={({ item }) => <EntryCard e={item} today={today} currency={currency} canPay={canWrite(role)} />}
    />
  );
}
