import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ActivityItem, buildActivity, ReceivedRow } from './activity';
import type { OnlineOrder } from './inventory';
import { supabase, unwrap } from './supabase';
import type { Invoice, Payment, PurchaseBalance, Quotation, ShopBalance } from './types';

const PAGE = 1000; // Supabase returns at most 1000 rows per request

/**
 * What happened on each day. Uses the same queries (and so the same cache) as the other screens.
 * Parts that are not set up yet (a migration not run) are left out quietly.
 */
export function useActivity(bid: string): { days: Map<string, ActivityItem[]>; loading: boolean } {
  const on = !!bid;
  const purchases = useQuery({
    queryKey: ['purchase-balances', bid], enabled: on,
    queryFn: async () => unwrap(await supabase.from('purchase_balances').select('*').eq('business_id', bid).order('purchase_date', { ascending: false }).order('created_at', { ascending: false })) as unknown as PurchaseBalance[],
  });
  const shops = useQuery({
    queryKey: ['shop-balances-all', bid], enabled: on,
    queryFn: async () => unwrap(await supabase.from('shop_balances').select('*').eq('business_id', bid).order('shop_name')) as unknown as ShopBalance[],
  });
  const payments = useQuery({
    queryKey: ['payments', bid], enabled: on,
    queryFn: async () => unwrap(await supabase.from('payments').select('*, shops(shop_name)').eq('business_id', bid).order('payment_date', { ascending: false })) as unknown as Payment[],
  });
  const invoices = useQuery({
    queryKey: ['invoices', bid], enabled: on,
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Invoice[],
  });
  const quotations = useQuery({
    queryKey: ['quotations', bid], enabled: on,
    queryFn: async () => unwrap(await supabase.from('quotations').select('*, customers(customer_name, phone, email, address)').eq('business_id', bid).order('created_at', { ascending: false })) as unknown as Quotation[],
  });
  const orders = useQuery({
    queryKey: ['online-orders', bid], enabled: on,
    queryFn: async () => unwrap(await supabase.from('online_orders').select('*').eq('business_id', bid).order('order_date', { ascending: false }).order('created_at', { ascending: false })) as unknown as OnlineOrder[],
  });
  const received = useQuery({
    queryKey: ['activity-received', bid], enabled: on,
    queryFn: async () => {
      const rows: ReceivedRow[] = [];
      for (let start = 0; ; start += PAGE) {
        const page = unwrap(await supabase.from('invoice_payments').select('id, amount, payment_method, paid_on, status, invoice_id, invoices(invoice_number, customers(customer_name))')
          .eq('business_id', bid).order('paid_on', { ascending: false }).order('id').range(start, start + PAGE - 1)) as unknown as ReceivedRow[];
        rows.push(...page);
        if (page.length < PAGE) return rows;
      }
    },
  });
  const days = useMemo(() => buildActivity({
    purchases: purchases.data, shopNames: new Map((shops.data ?? []).map((s) => [s.shop_id, s.shop_name])), payments: payments.data,
    invoices: invoices.data, received: received.data, orders: orders.data, quotations: quotations.data,
  }), [purchases.data, shops.data, payments.data, invoices.data, received.data, orders.data, quotations.data]);
  return { days, loading: purchases.isLoading || payments.isLoading };
}
