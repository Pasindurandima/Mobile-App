import React, { useMemo, useEffect } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useAuth } from '../../src/context/AuthContext';
import { useBusiness } from '../../src/context/BusinessContext';
import { formatDate, greeting, localDateOf, monthStartISO, todayISO } from '../../src/lib/dates';
import { formatMoney, fromCents, toCents } from '../../src/lib/money';
import { methodLabel, PAYMENT_STATE_BADGE, paymentState } from '../../src/lib/labels';
import { PaidOrder, ReceivedPayment, Refund, summarizeIncome } from '../../src/lib/income';
import { invoiceTotals } from '../../src/lib/invoices';
import { stockState } from '../../src/lib/inventory';
import { useStock } from '../../src/lib/useStock';
import { scheduleReminders } from '../../src/lib/notifications';
import { canWrite, Payment, PurchaseBalance, ShopBalance, Invoice, Invitation } from '../../src/lib/types';
import { BrandHero } from '../../src/components/BrandHero';
import { CalendarEntry, fromInvoice, fromPurchase } from '../../src/lib/calendar';
import { BusinessMark } from '../../src/components/BusinessMark';
import { useBranding } from '../../src/lib/branding';
import { useActivity } from '../../src/lib/useActivity';
import { QuickScan } from '../../src/components/QuickScan';
import { PaymentCalendar } from '../../src/components/PaymentCalendar';
import {
  Avatar, Badge, Card, Empty, IconAction, IconBubble, IconButton, ListItem, Money, Muted, QueryState, Row,
  SectionHeader, Skeleton, StatCard, T,
} from '../../src/components/ui';
import { colors, fonts, space } from '../../src/theme';

const sumCents = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export default function Dashboard() {
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const monthStart = monthStartISO();

  const profile = useQuery({
    queryKey: ['profile', session?.user.id], enabled: !!session,
    queryFn: async () => unwrap(await supabase.from('profiles').select('full_name').eq('id', session!.user.id).single()) as unknown as { full_name: string },
  });
  // All suppliers, including inactive ones: money still owed to an inactive supplier
  // must stay in the outstanding total.
  const shops = useQuery({
    queryKey: ['shop-balances-all', bid],
    queryFn: async () => unwrap(await supabase.from('shop_balances').select('*').eq('business_id', bid).order('shop_name')) as unknown as ShopBalance[],
  });
  const purchases = useQuery({
    queryKey: ['purchase-balances', bid],
    queryFn: async () =>
      unwrap(await supabase.from('purchase_balances').select('*').eq('business_id', bid).order('purchase_date', { ascending: false }).order('created_at', { ascending: false })) as unknown as PurchaseBalance[],
  });
  const payments = useQuery({
    queryKey: ['payments', bid],
    queryFn: async () =>
      unwrap(await supabase.from('payments').select('*, shops(shop_name)').eq('business_id', bid).order('payment_date', { ascending: false })) as unknown as Payment[],
  });
  const unread = useQuery({
    queryKey: ['unread', bid],
    queryFn: async () => {
      const r = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('is_read', false);
      if (r.error) throw new Error(r.error.message);
      return r.count ?? 0;
    },
  });

  // Customer invoices. The card is hidden until migration 007 has been run.
  const sales = useQuery({
    queryKey: ['invoices', bid],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Invoice[],
  });
  const customerDebt = invoiceTotals(sales.data ?? [], todayISO());
  // Money received this month. Hidden until migration 008 has been run.
  const received = useQuery({
    queryKey: ['income-month', bid, monthStart],
    queryFn: async () => unwrap(await supabase.from('invoice_payments').select('id, amount, payment_method, paid_on, status, invoice_id').eq('business_id', bid).gte('paid_on', monthStart)) as unknown as ReceivedPayment[],
  });
  const logo = useBranding(bid);
  // Invitations to other businesses, addressed to my email.
  const myInvites = useQuery({
    queryKey: ['my-invitations', session?.user.id], enabled: !!session,
    queryFn: async () => (unwrap(await supabase.from('invitations').select('*, businesses(business_name)').eq('status', 'pending').gt('expires_at', new Date().toISOString())) as unknown as Invitation[])
      .filter((i) => i.email.toLowerCase() === (session?.user.email ?? '').toLowerCase()),
  });
  // Products at or under their low stock level. Hidden until migration 009 has been run.
  const stock = useStock(bid);
  const needBuying = (stock.data ?? []).filter((p) => p.is_active && (stockState(p) === 'low' || stockState(p) === 'out') && p.reorder_level !== null);
  const paidOrders = useQuery({
    queryKey: ['income-orders-month', bid, monthStart],
    queryFn: async () => {
      const { data, error } = await supabase.from('online_orders').select('id, channel, order_number, payment_type, customer_name, payout_amount, payout_on').eq('business_id', bid).gte('payout_on', monthStart);
      return error ? [] : (data as PaidOrder[]);
    },
  });
  const activity = useActivity(bid);
  // Payment calendar: supplier purchases to pay and customer invoices to collect.
  const calendarEntries = useMemo(() => {
    const names = new Map((shops.data ?? []).map((s) => [s.shop_id, s.shop_name]));
    return [...(purchases.data ?? []).map((p) => fromPurchase(p, names.get(p.shop_id) ?? 'Supplier', todayISO())),
      ...(sales.data ?? []).map((i) => fromInvoice(i, todayISO())).filter((e): e is CalendarEntry => !!e)];
  }, [purchases.data, shops.data, sales.data]);
  const monthRefunds = useQuery({
    queryKey: ['income-refunds-month', bid, monthStart],
    queryFn: async () => {
      const { data, error } = await supabase.from('sales_returns').select('id, return_number, invoice_id, customer_id, return_date, refund_amount, refund_method, status').eq('business_id', bid).gte('return_date', monthStart).gt('refund_amount', 0);
      return error ? [] : (data as unknown as Refund[]);
    },
  });
  // Open warranty claims. Hidden until migration 013 has been run.
  const openClaims = useQuery({
    queryKey: ['claims-open', bid],
    queryFn: async () => {
      const { data, error } = await supabase.from('warranty_claims').select('id, status').eq('business_id', bid).neq('status', 'closed');
      return error ? [] : (data as { id: string; status: string }[]);
    },
  });
  const claimsReady = (openClaims.data ?? []).filter((c) => c.status === 'ready').length;
  const monthIncome = summarizeIncome(received.data ?? [], { from: monthStart, to: todayISO() }, paidOrders.data ?? [], monthRefunds.data ?? []);

  // Housekeeping once per visit: expire old quotations, create due-date notifications, schedule local reminders.
  useEffect(() => {
    if (!bid) return;
    (async () => {
      await supabase.rpc('expire_quotations', { p_business: bid });
      await supabase.rpc('generate_due_notifications', { p_business: bid });
      qc.invalidateQueries({ queryKey: ['unread', bid] });
    })();
  }, [bid]);

  useEffect(() => {
    if (!purchases.data || !shops.data) return;
    const names = new Map(shops.data.map((s) => [s.shop_id, s.shop_name]));
    const items = purchases.data
      .filter((p) => p.outstanding > 0 && p.due_date)
      .map((p) => {
        const d = new Date(`${p.due_date}T09:00:00`);
        return { title: 'Payment due today', body: `${names.get(p.shop_id) ?? 'Supplier'} - invoice ${p.invoice_number}: ${formatMoney(p.outstanding, currency)}`, date: d };
      });
    scheduleReminders(items).catch(() => {});
  }, [purchases.data, shops.data, currency]);

  const shopList = shops.data ?? [];
  const totalOutstanding = fromCents(sumCents(shopList.map((x) => toCents(x.outstanding))));
  const owingCount = shopList.filter((s) => Number(s.outstanding) > 0).length;
  const monthPurchases = fromCents(sumCents((purchases.data ?? []).filter((p) => p.purchase_date >= monthStart).map((p) => toCents(p.total_amount))));
  const activePayments = (payments.data ?? []).filter((p) => p.status === 'active');
  const monthPayments = fromCents(sumCents(activePayments.filter((p) => localDateOf(p.payment_date) >= monthStart).map((p) => toCents(p.amount))));
  const top = [...shopList].filter((s) => Number(s.outstanding) > 0).sort((a, b) => Number(b.outstanding) - Number(a.outstanding)).slice(0, 5);
  const loading = shops.isLoading || purchases.isLoading || payments.isLoading;
  const err = shops.error || purchases.error || payments.error;
  const refetchAll = () => { shops.refetch(); purchases.refetch(); payments.refetch(); unread.refetch(); };
  const firstName = (profile.data?.full_name ?? '').trim().split(/\s+/)[0];
  const write = canWrite(role);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <QueryScroll refreshing={shops.isRefetching} onRefresh={refetchAll}>
        {/* Header */}
        <BrandHero style={{ paddingTop: insets.top + space.md, paddingHorizontal: space.lg, paddingBottom: 84 }}>
          <Row>
            <Pressable onPress={() => router.push('/select-business')} accessibilityRole="button" accessibilityLabel="Switch business"
              style={{ flexDirection: 'row', alignItems: 'center', flex: 1, paddingVertical: 6 }}>
              {logo.data?.logo ? <View style={{ marginRight: 8 }}><BusinessMark name={business?.business_name ?? ''} logo={logo.data.logo} size={30} /></View> : null}
              <T v="smallStrong" color="#C7D2FE" numberOfLines={1} style={{ flexShrink: 1 }}>{business?.business_name}</T>
              <Ionicons name="chevron-down" size={16} color="#C7D2FE" style={{ marginLeft: 4 }} />
            </Pressable>
            <View style={{ backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 14, marginRight: 8 }}>
              <QuickScan color="#fff" />
            </View>
            <View style={{ backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 14 }}>
              <IconButton icon="notifications-outline" label="Alerts" color="#fff" badge={unread.data ?? 0} onPress={() => router.push('/notifications')} />
            </View>
          </Row>
          <T v="display" color="#fff" style={{ marginTop: space.sm }}>{greeting()}{firstName ? `, ${firstName}` : ''}</T>
          <T v="small" color="#C7D2FE" style={{ marginTop: 2 }}>Here is where your business stands today.</T>
        </BrandHero>

        <View style={{ paddingHorizontal: space.lg, marginTop: -64 }}>
          {/* Hero: total outstanding */}
          <Card style={{ padding: space.xl }} onPress={() => router.push('/suppliers')} accessibilityLabel={`Total outstanding to suppliers ${formatMoney(totalOutstanding, currency)}`}>
            <Row>
              <Muted>Total owed to suppliers</Muted>
              <IconBubble icon="trending-down-outline" tone="accent" size={34} />
            </Row>
            {loading ? <Skeleton height={34} width="70%" style={{ marginTop: 6 }} /> : (
              <Money style={{ fontSize: 30, lineHeight: 36, marginTop: 4, fontFamily: fonts.heavy }}>{formatMoney(totalOutstanding, currency)}</Money>
            )}
            <T v="small" color={colors.muted} style={{ marginTop: 6 }}>
              {owingCount === 0 ? 'All suppliers are settled' : `${owingCount} supplier${owingCount === 1 ? '' : 's'} with a balance`}
            </T>
          </Card>

          <Row style={{ alignItems: 'stretch' }}>
            <StatCard style={{ marginRight: space.md }} label="Purchases this month" value={formatMoney(monthPurchases, currency)} icon="receipt-outline" tone="primary" />
            <StatCard label="Paid this month" value={formatMoney(monthPayments, currency)} icon="wallet-outline" tone="ok" />
          </Row>

          {myInvites.data?.length ? (
            <ListItem title={`You have ${myInvites.data.length} invitation${myInvites.data.length === 1 ? '' : 's'}`} subtitle={myInvites.data.map((i) => i.businesses?.business_name ?? 'A business').join(', ')}
              left={<IconBubble icon="mail-unread-outline" tone="accent" size={44} />} onPress={() => router.push('/select-business')} />
          ) : null}
          {needBuying.length ? (
            <ListItem title={`${needBuying.length} product${needBuying.length === 1 ? '' : 's'} to buy`} subtitle={needBuying.slice(0, 3).map((p) => p.product_name).join(', ')}
              left={<IconBubble icon="layers-outline" tone="warn" size={44} />} onPress={() => router.push({ pathname: '/inventory', params: { show: 'low' } })} />
          ) : null}
          {received.data ? (
            <ListItem title="Received this month" subtitle={`${monthIncome.count} payment${monthIncome.count === 1 ? '' : 's'} and orders`}
              left={<IconBubble icon="trending-up-outline" tone="ok" size={44} />} right={<Money color={colors.ok}>{formatMoney(fromCents(monthIncome.totalCents), currency)}</Money>} onPress={() => router.push('/income')} />
          ) : null}
          {openClaims.data?.length ? (
            <ListItem title="Warranty claims" subtitle={`${openClaims.data.length} open${claimsReady ? `, ${claimsReady} ready for the customer` : ''}`}
              left={<IconBubble icon="construct-outline" tone={claimsReady ? 'ok' : 'warn'} size={44} />} onPress={() => router.push('/claims')} />
          ) : null}
          {sales.data ? (
            <ListItem title="Customers owe you" subtitle={customerDebt.unpaid ? `${customerDebt.unpaid} unpaid invoice${customerDebt.unpaid === 1 ? '' : 's'}${customerDebt.overdue ? `, ${customerDebt.overdue} overdue` : ''}` : 'Tap to make an invoice'}
              left={<IconBubble icon="people-outline" tone="info" size={44} />} right={<Money>{formatMoney(fromCents(customerDebt.owedCents), currency)}</Money>} onPress={() => router.push('/invoices')} />
          ) : null}

          {write ? (
            <Card style={{ flexDirection: 'row', paddingVertical: space.md, paddingHorizontal: space.sm }}>
              <IconAction icon="add-circle-outline" label="Purchase" tone="primary" onPress={() => router.push('/purchases/new')} />
              <IconAction icon="cash-outline" label="Payment" tone="ok" onPress={() => router.push('/payments/new')} />
              <IconAction icon="storefront-outline" label="Supplier" tone="accent" onPress={() => router.push('/shops/form')} />
              <IconAction icon="document-text-outline" label="Quote" tone="info" onPress={() => router.push('/quotations/form')} />
            </Card>
          ) : null}

          <QueryState isLoading={loading} error={err} skeleton onRetry={refetchAll}>
            <SectionHeader title="Top balances" action={top.length ? 'All suppliers' : undefined} onAction={() => router.push('/suppliers')} />
            {top.length === 0 ? <Card><Empty icon="checkmark-done-outline" text="No outstanding balances. Nice work." /></Card> : top.map((s) => (
              <ListItem key={s.shop_id} title={s.shop_name} subtitle={s.phone} left={<Avatar name={s.shop_name} />}
                right={<Money color={colors.danger}>{formatMoney(s.outstanding, currency)}</Money>}
                onPress={() => router.push({ pathname: '/shops/[id]', params: { id: s.shop_id } })} />
            ))}

            <SectionHeader title="Recent purchases" action={(purchases.data ?? []).length ? 'See all' : undefined} onAction={() => router.push('/purchases')} />
            {(purchases.data ?? []).length === 0 ? (
              <Card><Empty icon="receipt-outline" text="No purchases recorded yet." action={write ? 'New purchase' : undefined} onAction={() => router.push('/purchases/new')} /></Card>
            ) : (purchases.data ?? []).slice(0, 4).map((p) => {
              const st = PAYMENT_STATE_BADGE[paymentState(p)];
              return (
                <ListItem key={p.purchase_id} title={`Invoice ${p.invoice_number}`} subtitle={formatDate(p.purchase_date)} left={<IconBubble icon="receipt-outline" />}
                  right={<><Money>{formatMoney(p.total_amount, currency)}</Money><View style={{ marginTop: 4 }}><Badge text={st.text} tone={st.tone} /></View></>}
                  onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: p.purchase_id } })} />
              );
            })}

            <SectionHeader title="Recent payments" action={activePayments.length ? 'See all' : undefined} onAction={() => router.push('/payments')} />
            {activePayments.length === 0 ? <Card><Empty icon="wallet-outline" text="No payments recorded yet." /></Card> : activePayments.slice(0, 4).map((p) => (
              <ListItem key={p.id} title={p.shops?.shop_name ?? 'Supplier'} subtitle={`${formatDate(localDateOf(p.payment_date))} · ${methodLabel(p.payment_method)}`}
                left={<IconBubble icon="arrow-up-outline" tone="ok" />} right={<Money color={colors.ok}>{formatMoney(p.amount, currency)}</Money>}
                onPress={() => router.push({ pathname: '/payments/[id]', params: { id: p.id } })} />
            ))}

            <SectionHeader title="Payment calendar" action="See all" onAction={() => router.push('/due')} />
            <PaymentCalendar entries={calendarEntries} activity={activity.days} currency={currency} canPay={write} />
          </QueryState>
        </View>
      </QueryScroll>
    </View>
  );
}

/** Scroll view with pull-to-refresh, without the default page padding (the header is full-width). */
function QueryScroll({ children, refreshing, onRefresh }: { children: React.ReactNode; refreshing: boolean; onRefresh: () => void }) {
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" colors={[colors.primary]} />}>
      {children}
    </ScrollView>
  );
}
