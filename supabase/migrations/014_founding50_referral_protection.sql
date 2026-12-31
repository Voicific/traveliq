-- Founding 50 commercial rules approved 31 Dec 2026. Review only; keep
-- affiliate activation closed pending final legal/payment and release approval.
begin;
update public.programme_activation set is_open=false,terms_version=null,approval_reference=null,approved_by=null,approved_at=null where programme='affiliate';
alter table public.programme_activation drop constraint programme_activation_check;
alter table public.programme_activation add constraint programme_current_approval check(not is_open or
 (terms_version=case programme when 'affiliate' then 'founding-v2' else 'founding-v1' end and approval_reference is not null and approved_by is not null and approved_at is not null));
create or replace function public.set_programme_activation(p_programme text,p_open boolean,p_terms_version text,p_approval_reference text)
returns void language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 if p_programme not in ('beta','affiliate') or p_programme is null or p_open is null then raise exception 'Invalid programme activation';end if;
 if p_approval_reference is null or length(trim(p_approval_reference)) not between 8 and 250 then raise exception 'Record an approval or closure reference';end if;
 if p_open and p_terms_version is distinct from (case p_programme when 'affiliate' then 'founding-v2' else 'founding-v1' end) then raise exception 'Current programme terms approval required';end if;
 update public.programme_activation set is_open=p_open,terms_version=case when p_open then p_terms_version end,approval_reference=case when p_open then trim(p_approval_reference) end,approved_by=case when p_open then auth.uid() end,approved_at=case when p_open then now() end where programme=p_programme;
 insert into public.programme_activation_events(programme,is_open,terms_version,approval_reference,actor_id) values(p_programme,p_open,p_terms_version,trim(p_approval_reference),auth.uid());
end $$;
create or replace function public.require_programme_open(p_programme text) returns void language plpgsql security definer set search_path='' as $$ declare enabled boolean;begin
 select is_open and terms_version=case programme when 'affiliate' then 'founding-v2' else 'founding-v1' end into enabled from public.programme_activation where programme=p_programme for share;
 if enabled is distinct from true then raise exception 'Programme is not open'; end if;
end $$;
drop policy affiliate_public_insert on public.affiliate_applications;
create policy affiliate_public_insert on public.affiliate_applications for insert to anon,authenticated with check(status='pending' and reviewed_at is null and terms_version='founding-v2');

-- Permanent numbered allocation, separate from applicant identity. No slot is
-- reused after approval, deletion or termination. No unapproved tier 51.
create table public.founding_affiliate_allocations (
 slot smallint primary key check(slot between 1 and 50),
 allocated_at timestamptz not null default now()
);
alter table public.founding_affiliate_allocations enable row level security;
revoke all on public.founding_affiliate_allocations from public,anon,authenticated;
grant select on public.founding_affiliate_allocations to authenticated;
create policy founding_slots_admin_read on public.founding_affiliate_allocations for select to authenticated using(public.is_admin());
alter table public.affiliate_profiles add column founding_slot smallint unique references public.founding_affiliate_allocations(slot);
alter table public.affiliate_profiles add column agreement_reference text;
-- Old test/legacy account is NOT silently awarded a founding place.
-- Browser roles cannot create profiles or mutate immutable founding rights.
revoke insert,update on public.affiliate_profiles from public,anon,authenticated;
grant update(tier,commission_rate,status,company) on public.affiliate_profiles to authenticated;
create function public.guard_founding_affiliate_slot() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='UPDATE' and (new.founding_slot is distinct from old.founding_slot or new.agreement_reference is distinct from old.agreement_reference) then raise exception 'Founding allocation and agreement are immutable';end if;
 return new;
end $$;
create trigger guard_founding_affiliate_slot before update on public.affiliate_profiles for each row execute function public.guard_founding_affiliate_slot();
create or replace function public.accept_affiliate_application(p_application_id uuid,p_tracking_code text,p_notes text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.affiliate_applications%rowtype; v_id uuid; v_slot smallint; existing_id uuid;
begin
 perform public.require_programme_open('affiliate');
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required'; end if;
 select * into a from public.affiliate_applications where id=p_application_id and status='pending' for update;
 if not found then raise exception 'Application not pending';end if;
 if a.terms_version is distinct from 'founding-v2' then raise exception 'Applicant must accept the current programme terms';end if;
 if p_tracking_code is null or p_tracking_code !~ '^[A-Za-z0-9-]{4,64}$' then raise exception 'Invalid referral code';end if;
 if p_notes is null or length(trim(p_notes)) not between 8 and 250 then raise exception 'Verified eligibility and signed agreement reference required';end if;
 perform pg_advisory_xact_lock(762950);
 select id into existing_id from public.affiliate_profiles where lower(trim(email))=lower(trim(a.email));
 if existing_id is not null then raise exception 'Existing affiliate profile; reconcile prior account before allocating a founding place';end if;
 select n into v_slot from generate_series(1,50) n where not exists(select 1 from public.founding_affiliate_allocations f where f.slot=n) order by n limit 1;
 if v_slot is null then raise exception 'All 50 founding places allocated; leave application pending until a new offer is approved';end if;
 insert into public.founding_affiliate_allocations(slot) values(v_slot);
 insert into public.affiliate_profiles(application_id,first_name,last_name,email,company,linkedin,tracking_code,commission_rate,notes,founding_slot,agreement_reference)
 values(a.id,a.first_name,a.last_name,lower(trim(a.email)),a.company,a.linkedin,upper(p_tracking_code),20,null,v_slot,trim(p_notes)) returning id into v_id;
 update public.affiliate_applications set status='approved',reviewed_at=now() where id=a.id;
 return v_id;
end $$;
create or replace function public.claim_affiliate_profile()
returns void language plpgsql security definer set search_path='' as $$
declare v_email text;begin
 perform public.require_programme_open('affiliate');
 select lower(email) into v_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if v_email is null then raise exception 'Verified email required';end if;
 update public.affiliate_profiles set user_id=auth.uid() where lower(email)=v_email and user_id is null and status='active' and founding_slot is not null;
end $$;

-- First written acceptance starts the protection clock, not link click or
-- application. Expiry does not cut off renewals for conversions already signed.
alter table public.affiliate_introductions add column accepted_at timestamptz,
 add column protected_until timestamptz,
 add column acceptance_reference text,
 add column last_extension_reference text;
alter table public.affiliate_introductions add constraint referral_acceptance_pair check(
 (accepted_at is null and protected_until is null and acceptance_reference is null)
 or (accepted_at is not null and protected_until>=accepted_at+interval '180 days' and acceptance_reference is not null));
-- Only existing normal pipeline fields are writable by admins; written
-- acceptance/extension fields are available via explicit admin RPCs below.
revoke update on public.affiliate_introductions from public,anon,authenticated;
grant update(status,subscription_type,subscription_value,signed_at,admin_notes) on public.affiliate_introductions to authenticated;
revoke insert on public.affiliate_introductions from public,anon,authenticated;
grant insert(affiliate_id,supplier_company,contact_name,contact_email,supplier_type,notes) on public.affiliate_introductions to authenticated;
create function public.guard_founding_referral() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if tg_op='INSERT' then
  if not exists(select 1 from public.affiliate_profiles p where p.id=new.affiliate_id and p.founding_slot is not null and p.status='active') then raise exception 'Approved Founding 50 affiliate required';end if;
  if new.accepted_at is not null or new.protected_until is not null or new.acceptance_reference is not null or new.last_extension_reference is not null or new.status<>'registered' then raise exception 'Referral must begin pending written acceptance';end if;
 else
  if new.affiliate_id is distinct from old.affiliate_id or new.supplier_company is distinct from old.supplier_company or new.contact_email is distinct from old.contact_email then raise exception 'Referral identity is immutable';end if;
  if new.status is distinct from old.status and new.status not in ('registered','lost','duplicate') and old.status<>'signed' then
   if old.status in ('lost','duplicate') or new.accepted_at is null or new.protected_until<now() then raise exception 'Current written referral acceptance required';end if;
   if new.status='signed' then new.signed_at=now();end if;
  end if;
  if old.status='signed' and (new.status is distinct from old.status or new.signed_at is distinct from old.signed_at) then raise exception 'Signed attribution is immutable; reconcile cancellations through separate payment eligibility';end if;
 end if;
 return new;
end $$;
create trigger zz_guard_founding_referral before insert or update on public.affiliate_introductions for each row execute function public.guard_founding_referral();
create function public.accept_founding_referral(p_id uuid,p_reference text) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform public.require_programme_open('affiliate');
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 if p_reference is null or length(trim(p_reference)) not between 8 and 250 then raise exception 'Record written acceptance reference';end if;
 update public.affiliate_introductions i set accepted_at=now(),protected_until=now()+interval '180 days',acceptance_reference=trim(p_reference)
 where i.id=p_id and i.status='registered' and i.accepted_at is null and exists(select 1 from public.affiliate_profiles p where p.id=i.affiliate_id and p.founding_slot is not null and p.status='active');
 if not found then raise exception 'Pending eligible introduction required';end if;
end $$;
create function public.extend_founding_referral(p_id uuid,p_reference text) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform public.require_programme_open('affiliate');
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 if p_reference is null or length(trim(p_reference)) not between 8 and 250 then raise exception 'Record ongoing discussions and written extension reference';end if;
 update public.affiliate_introductions i set protected_until=greatest(i.protected_until,now()+interval '180 days'),last_extension_reference=trim(p_reference)
 where i.id=p_id and i.status in ('registered','contacted','demo_scheduled','demo_done','proposal_sent') and i.accepted_at is not null and i.protected_until>=now()
 and exists(select 1 from public.affiliate_profiles p where p.id=i.affiliate_id and p.founding_slot is not null and p.status='active');
 if not found then raise exception 'Current protected unsold introduction required';end if;
end $$;
revoke all on function public.accept_founding_referral(uuid,text),public.extend_founding_referral(uuid,text) from public,anon,authenticated;
grant execute on function public.accept_founding_referral(uuid,text),public.extend_founding_referral(uuid,text) to authenticated;
create or replace view public.affiliate_summary with (security_invoker=true) as
select p.id,p.first_name||' '||p.last_name as full_name,p.email,p.tier,p.commission_rate,p.status as affiliate_status,p.accepted_at,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id) as total_introductions,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id and i.status='signed') as signed_count,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id and i.status='signed' and i.subscription_type='annual') as annual_count,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id and i.status='signed' and i.subscription_type='monthly') as monthly_count,
 coalesce((select sum(c.commission_amount) from public.affiliate_commissions c where c.affiliate_id=p.id and c.status in ('approved','paid')),0) as total_commission_earned,
 coalesce((select sum(c.commission_amount) from public.affiliate_commissions c where c.affiliate_id=p.id and c.status='pending'),0) as commission_pending
, p.founding_slot
from public.affiliate_profiles p;

create or replace function public.record_confirmed_affiliate_payment(p_id uuid,p_reference text,p_net numeric,p_paid_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.affiliate_introductions%rowtype; a public.affiliate_profiles%rowtype; v_id uuid;
begin
 perform public.require_programme_open('affiliate');
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required'; end if;
 if p_reference is null or length(trim(p_reference)) not between 3 and 120 or p_net is null or p_net<=0 or p_net>99999999 or p_paid_at is null or p_paid_at>now() then raise exception 'Valid received GBP payment required'; end if;
 select * into i from public.affiliate_introductions where id=p_id and status='signed' and accepted_at is not null and subscription_type in ('monthly','annual') for update;
 if not found then raise exception 'Signed subscription required'; end if;
 select * into a from public.affiliate_profiles where id=i.affiliate_id and status='active' and founding_slot is not null;
 if not found then raise exception 'Active affiliate required'; end if;
 insert into public.affiliate_commissions(affiliate_id,introduction_id,period_label,subscription_type,subscription_value,commission_rate,commission_amount,due_date,supplier_payment_reference,supplier_paid_at)
 values(a.id,i.id,to_char(p_paid_at at time zone 'UTC','YYYY-MM-DD'),i.subscription_type,round(p_net,2),20,round(round(p_net,2)*0.20,2),(p_paid_at at time zone 'UTC')::date+30,trim(p_reference),p_paid_at)
 returning id into v_id;
 update public.affiliate_introductions set first_payment_at=coalesce(first_payment_at,p_paid_at) where id=i.id;
 return v_id;
end $$;

commit;
