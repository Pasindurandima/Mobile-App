-- =====================================================================
-- CredTrack migration 004 - Read-only totals for the dashboard.
-- All sums are NUMERIC and use the business time zone. Purchases, supplier
-- payments and other expenses are always separate numbers, never combined.
-- SECURITY INVOKER: Row Level Security still decides what the user can read.
-- Run after 002, once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create function public.dashboard_summary(p_business uuid)
returns table (total_outstanding numeric, suppliers_owing int,
               month_purchases numeric, month_payments numeric, month_expenses numeric,
               overdue_count int, overdue_amount numeric, due_soon_count int, due_soon_amount numeric)
language sql stable security invoker set search_path = public as $$
  with d as (
    select public.business_today(p_business) as today,
           date_trunc('month', public.business_today(p_business))::date as m0,
           (date_trunc('month', public.business_today(p_business)) + interval '1 month')::date as m1,
           coalesce((select timezone from public.businesses where id = p_business), 'Asia/Colombo') as tz
  ), pb as (
    select b.* from public.purchase_balances b where b.business_id = p_business
  )
  select
    coalesce((select sum(outstanding) from pb), 0),
    (select count(distinct shop_id)::int from pb where outstanding > 0),
    coalesce((select sum(total_amount) from pb, d where purchase_date >= d.m0 and purchase_date < d.m1), 0),
    coalesce((select sum(p.amount) from public.payments p, d where p.business_id = p_business and p.status = 'active'
              and (p.payment_date at time zone d.tz)::date >= d.m0 and (p.payment_date at time zone d.tz)::date < d.m1), 0),
    coalesce((select sum(e.amount) from public.expenses e, d where e.business_id = p_business and e.status = 'active'
              and e.expense_date >= d.m0 and e.expense_date < d.m1), 0),
    (select count(*)::int from pb, d where outstanding > 0 and due_date < d.today),
    coalesce((select sum(outstanding) from pb, d where outstanding > 0 and due_date < d.today), 0),
    (select count(*)::int from pb, d where outstanding > 0 and due_date between d.today and d.today + 3),
    coalesce((select sum(outstanding) from pb, d where outstanding > 0 and due_date between d.today and d.today + 3), 0);
$$;

-- One row per month from p_from's month to p_to's month (the latest 36 at most), including empty months.
create function public.monthly_totals(p_business uuid, p_from date, p_to date)
returns table (month text, purchases numeric, payments numeric, expenses numeric)
language sql stable security invoker set search_path = public as $$
  with d as (select coalesce((select timezone from public.businesses where id = p_business), 'Asia/Colombo') as tz),
  months as (
    select g::date as m, (g + interval '1 month')::date as m1
    from generate_series(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp), interval '1 month') g
    order by g desc limit 36
  )
  select to_char(m, 'YYYY-MM'),
    coalesce((select sum(p.total_amount) from public.purchases p
              where p.business_id = p_business and p.purchase_date >= m and p.purchase_date < m1), 0),
    coalesce((select sum(p.amount) from public.payments p, d
              where p.business_id = p_business and p.status = 'active'
                and (p.payment_date at time zone d.tz)::date >= m and (p.payment_date at time zone d.tz)::date < m1), 0),
    coalesce((select sum(e.amount) from public.expenses e
              where e.business_id = p_business and e.status = 'active' and e.expense_date >= m and e.expense_date < m1), 0)
  from months order by m;
$$;

revoke all on function public.dashboard_summary(uuid), public.monthly_totals(uuid, date, date) from public, anon;
grant execute on function public.dashboard_summary(uuid), public.monthly_totals(uuid, date, date) to authenticated;

commit;
