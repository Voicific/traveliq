-- Isolated review only. Do not deploy without staging authentication and privacy QA.
begin;
-- Initial repo schema limited categories to three lowercase strings; the current
-- directory uses a broader set of human-readable categories. Never limit new
-- suppliers to the obsolete three-value check (already absent in live metadata).
alter table public.suppliers drop constraint if exists suppliers_type_check;
-- Serialise first-profile creation and managed handover on the account row.
-- Supplier users must not bypass the guarded RPC with a direct insert.
drop policy suppliers_owner_insert on public.suppliers;
create policy suppliers_admin_insert on public.suppliers for insert to authenticated
  with check (public.is_admin());

create function public.create_my_supplier_draft()
returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); company text; existing uuid;
begin
  select p.company_name into company
  from public.profiles p join auth.users u on u.id=p.id
  where p.id=uid and p.role='supplier' and p.is_approved is true
    and u.email_confirmed_at is not null for update of p;
  if not found then raise exception 'Verified, approved supplier account required'; end if;
  select id into existing from public.suppliers where owner_id=uid order by created_at limit 1;
  if existing is not null then return existing; end if;
  insert into public.suppliers(owner_id,name,type,is_published,is_demo)
  values(uid,coalesce(nullif(trim(company),''),'My Travel Brand'),'Airline',false,false)
  returning id into existing;
  return existing;
end $$;
revoke all on function public.create_my_supplier_draft() from public,anon,authenticated;
grant execute on function public.create_my_supplier_draft() to authenticated;

-- Admin can see unassigned non-demo drafts, not private contents, through this narrow listing.
create function public.admin_managed_supplier_drafts()
returns table(id uuid,name text) language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Admin required'; end if;
  return query select s.id,s.name from public.suppliers s
    where s.owner_id is null and s.is_demo is false and s.is_published is false
    order by s.name,s.id;
end $$;
revoke all on function public.admin_managed_supplier_drafts() from public,anon,authenticated;
grant execute on function public.admin_managed_supplier_drafts() to authenticated;

-- Link only an unowned, unpublished, non-demo profile to a verified supplier
-- with no other profile. Never permit reassignment or publish as a side effect.
create function public.admin_handover_supplier_draft(p_supplier uuid,p_account uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Admin required'; end if;
  perform p.id from public.profiles p join auth.users u on p.id=u.id
    where p.id=p_account and p.role='supplier' and u.email_confirmed_at is not null for update of p;
  if not found then raise exception 'Verified supplier account required'; end if;
  if exists(select 1 from public.suppliers where owner_id=p_account) then raise exception 'Supplier account already owns a profile'; end if;
  update public.suppliers set owner_id=p_account where id=p_supplier
    and owner_id is null and is_demo is false and is_published is false;
  if not found then raise exception 'Only an unassigned unpublished non-demo draft can be handed over'; end if;
  -- Do not approve automatically. Admin may approve after checking identity/authority.
end $$;
revoke all on function public.admin_handover_supplier_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_handover_supplier_draft(uuid,uuid) to authenticated;
commit;
