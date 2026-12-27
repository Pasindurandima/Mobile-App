-- Additive sales-return and warranty-claim support.
-- Apply assignment_schema.sql first. Returns and claims are operational
-- records only; they never modify invoice totals, payments, or stock.

create table if not exists public.sales_returns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.customer_invoices(id),
  return_number text not null,
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'void')),
  notes text,
  created_by uuid references public.profiles(id),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, return_number),
  check ((status = 'approved') = (approved_at is not null))
);

create table if not exists public.sales_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.sales_returns(id) on delete cascade,
  invoice_item_id uuid not null references public.customer_invoice_items(id),
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  reason text not null check (length(trim(reason)) > 0),
  created_at timestamptz not null default now(),
  unique (return_id, invoice_item_id)
);

create index if not exists sales_returns_business_date
  on public.sales_returns (business_id, created_at desc);
create index if not exists sales_returns_invoice
  on public.sales_returns (invoice_id);
create index if not exists sales_return_items_return
  on public.sales_return_items (return_id);
create index if not exists sales_return_items_invoice_item
  on public.sales_return_items (invoice_item_id);

create table if not exists public.warranty_claims (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.customer_invoices(id),
  invoice_item_id uuid not null references public.customer_invoice_items(id),
  customer_id uuid not null references public.customers(id),
  claim_number text not null,
  product_name text not null check (length(trim(product_name)) > 0),
  description text not null check (length(trim(description)) > 0),
  status text not null default 'open'
    check (status in ('open', 'investigating', 'resolved', 'rejected', 'closed')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, claim_number)
);

create table if not exists public.warranty_claim_events (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.warranty_claims(id) on delete cascade,
  from_status text check (
    from_status is null or
    from_status in ('open', 'investigating', 'resolved', 'rejected', 'closed')
  ),
  to_status text not null
    check (to_status in ('open', 'investigating', 'resolved', 'rejected', 'closed')),
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists warranty_claims_business_date
  on public.warranty_claims (business_id, created_at desc);
create index if not exists warranty_claims_invoice
  on public.warranty_claims (invoice_id);
create index if not exists warranty_claim_events_claim_date
  on public.warranty_claim_events (claim_id, created_at);

drop trigger if exists sales_returns_updated on public.sales_returns;
create trigger sales_returns_updated before update on public.sales_returns
for each row execute function public.set_updated_at();
drop trigger if exists warranty_claims_updated on public.warranty_claims;
create trigger warranty_claims_updated before update on public.warranty_claims
for each row execute function public.set_updated_at();

alter table public.sales_returns enable row level security;
alter table public.sales_return_items enable row level security;
alter table public.warranty_claims enable row level security;
alter table public.warranty_claim_events enable row level security;

drop policy if exists sales_returns_select on public.sales_returns;
create policy sales_returns_select on public.sales_returns for select
  using (public.is_member(business_id));
drop policy if exists sales_return_items_select on public.sales_return_items;
create policy sales_return_items_select on public.sales_return_items for select
  using (exists (
    select 1 from public.sales_returns r
    where r.id = return_id and public.is_member(r.business_id)
  ));
drop policy if exists warranty_claims_select on public.warranty_claims;
create policy warranty_claims_select on public.warranty_claims for select
  using (public.is_member(business_id));
drop policy if exists warranty_claim_events_select
  on public.warranty_claim_events;
create policy warranty_claim_events_select
  on public.warranty_claim_events for select
  using (exists (
    select 1 from public.warranty_claims c
    where c.id = claim_id and public.is_member(c.business_id)
  ));

revoke all on public.sales_returns, public.sales_return_items,
  public.warranty_claims, public.warranty_claim_events
  from anon, authenticated;
grant select on public.sales_returns, public.sales_return_items,
  public.warranty_claims, public.warranty_claim_events to authenticated;

create or replace function public.create_sales_return(
  p_invoice uuid,
  p_notes text,
  p_items jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.customer_invoices;
  v_return uuid;
  v_number text;
begin
  select * into v_invoice
  from public.customer_invoices
  where id = p_invoice
  for share;
  if not found or not public.has_role(
    v_invoice.business_id, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Invoice not found or not allowed';
  end if;
  if v_invoice.status not in ('sent', 'paid') then
    raise exception 'Returns require a sent or paid invoice';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'A return needs at least one item';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as x(item)
    where nullif(trim(x.item->>'invoice_item_id'), '') is null
       or coalesce((x.item->>'quantity')::numeric, 0) <= 0
       or nullif(trim(x.item->>'reason'), '') is null
  ) then
    raise exception 'Each return item needs an invoice item, positive quantity, and reason';
  end if;
  if exists (
    select x.item->>'invoice_item_id'
    from jsonb_array_elements(p_items) as x(item)
    group by x.item->>'invoice_item_id'
    having count(*) > 1
  ) then
    raise exception 'An invoice item may only appear once per return';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as x(item)
    left join public.customer_invoice_items ii
      on ii.id = (x.item->>'invoice_item_id')::uuid
     and ii.invoice_id = p_invoice
    where ii.id is null
       or (x.item->>'quantity')::numeric > ii.quantity
  ) then
    raise exception 'Return items must belong to this invoice and not exceed the sold quantity';
  end if;

  v_number := 'RET-' || to_char(current_date, 'YYYYMMDD') || '-'
    || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.sales_returns (
    business_id, invoice_id, return_number, notes, created_by
  ) values (
    v_invoice.business_id, p_invoice, v_number,
    nullif(trim(p_notes), ''), auth.uid()
  ) returning id into v_return;

  insert into public.sales_return_items (
    return_id, invoice_item_id, product_name, quantity, reason
  )
  select v_return, ii.id, ii.product_name,
    (x.item->>'quantity')::numeric, trim(x.item->>'reason')
  from jsonb_array_elements(p_items) as x(item)
  join public.customer_invoice_items ii
    on ii.id = (x.item->>'invoice_item_id')::uuid
   and ii.invoice_id = p_invoice;
  return v_return;
end $$;

create or replace function public.set_sales_return_status(
  p_return uuid,
  p_status text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_return public.sales_returns;
  v_invoice public.customer_invoices;
begin
  select * into v_return
  from public.sales_returns
  where id = p_return
  for update;
  if not found or not public.has_role(
    v_return.business_id, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Return not found or not allowed';
  end if;
  if v_return.status <> 'draft' or p_status not in ('approved', 'void') then
    raise exception 'Only draft returns can be approved or voided';
  end if;
  if p_status = 'approved' then
    if not public.has_role(v_return.business_id, array['owner', 'admin']) then
      raise exception 'Only a business owner or admin can approve a return';
    end if;
    select * into v_invoice
    from public.customer_invoices
    where id = v_return.invoice_id
      and business_id = v_return.business_id
      and status in ('sent', 'paid')
    for update;
    if not found then
      raise exception 'The source invoice is no longer eligible for returns';
    end if;
    if exists (
      select 1
      from public.sales_return_items requested
      join public.customer_invoice_items ii
        on ii.id = requested.invoice_item_id
       and ii.invoice_id = v_return.invoice_id
      left join (
        select ri.invoice_item_id, sum(ri.quantity) as returned_quantity
        from public.sales_return_items ri
        join public.sales_returns r on r.id = ri.return_id
        where r.invoice_id = v_return.invoice_id
          and r.status = 'approved'
        group by ri.invoice_item_id
      ) approved on approved.invoice_item_id = ii.id
      where requested.return_id = p_return
        and requested.quantity + coalesce(approved.returned_quantity, 0)
          > ii.quantity
    ) then
      raise exception 'Approved returns cannot exceed the invoiced quantity';
    end if;
    update public.sales_returns
    set status = 'approved', approved_by = auth.uid(), approved_at = now()
    where id = p_return;
  else
    update public.sales_returns set status = 'void' where id = p_return;
  end if;
end $$;

create or replace function public.create_warranty_claim(
  p_invoice uuid,
  p_invoice_item uuid,
  p_description text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.customer_invoices;
  v_item public.customer_invoice_items;
  v_claim uuid;
  v_number text;
begin
  select * into v_invoice
  from public.customer_invoices
  where id = p_invoice
  for share;
  if not found or not public.has_role(
    v_invoice.business_id, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Invoice not found or not allowed';
  end if;
  if v_invoice.status not in ('sent', 'paid') then
    raise exception 'Claims require a sent or paid invoice';
  end if;
  select * into v_item
  from public.customer_invoice_items
  where id = p_invoice_item and invoice_id = p_invoice;
  if not found then
    raise exception 'Product must be an item on the selected invoice';
  end if;
  if nullif(trim(p_description), '') is null then
    raise exception 'A claim description is required';
  end if;

  v_number := 'CLM-' || to_char(current_date, 'YYYYMMDD') || '-'
    || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.warranty_claims (
    business_id, invoice_id, invoice_item_id, customer_id, claim_number,
    product_name, description, created_by
  ) values (
    v_invoice.business_id, p_invoice, v_item.id, v_invoice.customer_id,
    v_number, v_item.product_name, trim(p_description), auth.uid()
  ) returning id into v_claim;
  insert into public.warranty_claim_events (
    claim_id, from_status, to_status, note, created_by
  ) values (v_claim, null, 'open', 'Claim created', auth.uid());
  return v_claim;
end $$;

create or replace function public.transition_warranty_claim(
  p_claim uuid,
  p_status text,
  p_note text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_claim public.warranty_claims;
begin
  select * into v_claim
  from public.warranty_claims
  where id = p_claim
  for update;
  if not found or not public.has_role(
    v_claim.business_id, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Claim not found or not allowed';
  end if;
  if not (
    (v_claim.status = 'open'
      and p_status in ('investigating', 'resolved', 'rejected'))
    or (v_claim.status = 'investigating'
      and p_status in ('resolved', 'rejected'))
    or (v_claim.status in ('resolved', 'rejected') and p_status = 'closed')
  ) then
    raise exception 'Invalid claim status transition';
  end if;
  if p_note is not null and length(trim(p_note)) > 2000 then
    raise exception 'Claim notes may not exceed 2000 characters';
  end if;

  update public.warranty_claims set status = p_status where id = p_claim;
  insert into public.warranty_claim_events (
    claim_id, from_status, to_status, note, created_by
  ) values (
    p_claim, v_claim.status, p_status, nullif(trim(p_note), ''), auth.uid()
  );
end $$;

revoke all on function public.create_sales_return(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_sales_return(uuid, text, jsonb)
  to authenticated;
revoke all on function public.set_sales_return_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_sales_return_status(uuid, text)
  to authenticated;
revoke all on function public.create_warranty_claim(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.create_warranty_claim(uuid, uuid, text)
  to authenticated;
revoke all on function public.transition_warranty_claim(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.transition_warranty_claim(uuid, text, text)
  to authenticated;
