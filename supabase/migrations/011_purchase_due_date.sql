-- =====================================================================
-- CredTrack migration 011 - Set or change the due date of a credit purchase later,
-- so it appears on the payment calendar. Needs only schema.sql. Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create function public.set_purchase_due_date(p_purchase uuid, p_due date) returns void
language plpgsql security definer set search_path = public as $$
declare pur public.purchases;
begin
  select * into pur from public.purchases where id = p_purchase for update;
  if not found or not public.has_role(pur.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_due is not null and p_due < pur.purchase_date then raise exception 'The due date cannot be before the purchase date'; end if;
  update public.purchases set due_date = p_due where id = p_purchase;
  perform public._log(pur.business_id, 'due_date', 'purchase', p_purchase);
end $$;

revoke all on function public.set_purchase_due_date(uuid, date) from public, anon, authenticated;
grant execute on function public.set_purchase_due_date(uuid, date) to authenticated;

commit;
