-- Draft: apply only to staging after approval; no production migration executed.
begin;
create table public.beta_applications (
 id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade,
 email text not null, full_name text not null check (length(full_name) between 2 and 120),
 company text not null check (length(company) between 2 and 160), role text not null check (length(role) between 2 and 120),
 country text not null check (length(country) between 2 and 80),
 voucher_choice text not null check (voucher_choice in ('Amazon','One4all')),
 affiliate_interest boolean not null default false, terms_version text not null default 'founding-v1',
 status text not null default 'pending' check (status in ('pending','selected','waitlisted','feedback_received','completed','voucher_sent','declined')),
 reward_slot smallint unique check (reward_slot between 1 and 5),
 feedback jsonb, created_at timestamptz not null default now(),
 selected_at timestamptz, completed_at timestamptz, voucher_sent_at timestamptz,
 check ((status in ('selected','feedback_received','completed','voucher_sent')) = (reward_slot is not null))
);
-- Durable slot ledger contains no personal details. Deleting an applicant must not
-- reopen a paid place or allow the lifetime reward budget to exceed £250.
create table public.beta_reward_allocations (
 reward_slot smallint primary key check (reward_slot between 1 and 5),
 allocated_at timestamptz not null default now()
);
alter table public.beta_reward_allocations enable row level security;
revoke all on public.beta_reward_allocations from public, anon, authenticated;
grant select on public.beta_reward_allocations to authenticated;
create policy beta_reward_admin_read on public.beta_reward_allocations for select to authenticated using (public.is_admin());
alter table public.beta_applications enable row level security;
revoke all on public.beta_applications from anon, authenticated;
grant select on public.beta_applications to authenticated;
create policy beta_read on public.beta_applications for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create function public.apply_founding_beta(p_name text,p_company text,p_role text,p_country text,p_voucher text,p_affiliate boolean,p_terms boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
 select email into v_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if v_email is null or p_terms is distinct from true then raise exception 'Verified email and terms acceptance required'; end if;
 insert into public.beta_applications(user_id,email,full_name,company,role,country,voucher_choice,affiliate_interest)
 values(auth.uid(),v_email,trim(p_name),trim(p_company),trim(p_role),trim(p_country),p_voucher,coalesce(p_affiliate,false));
end $$;
create function public.submit_beta_feedback(p_feedback jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or p_feedback is null or jsonb_typeof(p_feedback) <> 'object' or pg_column_size(p_feedback)>12000
 or coalesce(p_feedback->>'tasks','') <> 'complete'
 or length(coalesce(p_feedback->>'experience',''))<20
 or length(coalesce(p_feedback->>'issues',''))<3
 or coalesce(p_feedback->>'rating','') not in ('1','2','3','4','5') then raise exception 'Complete all feedback fields'; end if;
 update public.beta_applications set feedback=p_feedback,status='feedback_received' where user_id=auth.uid() and status='selected';
 if not found then raise exception 'No selected beta application'; end if;
end $$;
create function public.manage_beta(p_id uuid,p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_slot smallint;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required'; end if;
 -- All selection requests serialize; unique slot is a second guard.
 perform pg_advisory_xact_lock(762901);
 if p_action='select' then
   select n into v_slot from generate_series(1,5) n where not exists(select 1 from public.beta_reward_allocations b where b.reward_slot=n) order by n limit 1;
   if v_slot is null then raise exception 'All five voucher places allocated'; end if;
   insert into public.beta_reward_allocations(reward_slot) values(v_slot);
   update public.beta_applications set status='selected',reward_slot=v_slot,selected_at=now() where id=p_id and status in ('pending','waitlisted');
 elsif p_action='waitlist' then
   update public.beta_applications set status='waitlisted' where id=p_id and status='pending';
 elsif p_action='decline' then
   update public.beta_applications set status='declined' where id=p_id and status in ('pending','waitlisted');
 elsif p_action='complete' then
   update public.beta_applications set status='completed',completed_at=now() where id=p_id and status='feedback_received';
 elsif p_action='voucher_sent' then
   update public.beta_applications set status='voucher_sent',voucher_sent_at=now() where id=p_id and status='completed';
 else raise exception 'Invalid action'; end if;
 if not found then raise exception 'Invalid application transition'; end if;
end $$;
revoke all on function public.apply_founding_beta(text,text,text,text,text,boolean,boolean),public.submit_beta_feedback(jsonb),public.manage_beta(uuid,text) from public,anon,authenticated;
grant execute on function public.apply_founding_beta(text,text,text,text,text,boolean,boolean),public.submit_beta_feedback(jsonb),public.manage_beta(uuid,text) to authenticated;

-- Reuse existing affiliate records; no new parallel affiliate tables.
alter table public.affiliate_profiles alter column commission_rate set default 20;
alter table public.affiliate_applications add column terms_version text;
drop policy affiliate_public_insert on public.affiliate_applications;
create policy affiliate_public_insert on public.affiliate_applications for insert to anon,authenticated with check (status='pending' and reviewed_at is null and terms_version='founding-v1');
create or replace function public.accept_affiliate_application(p_application_id uuid,p_tracking_code text,p_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.affiliate_applications%rowtype; v_id uuid;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required'; end if;
 select * into a from public.affiliate_applications where id=p_application_id and status='pending' for update;
 if not found then raise exception 'Application not pending'; end if;
 if a.terms_version is distinct from 'founding-v1' then raise exception 'Applicant must accept the current programme terms'; end if;
 if p_tracking_code !~ '^[A-Za-z0-9-]{4,64}$' then raise exception 'Invalid referral code'; end if;
 insert into public.affiliate_profiles(application_id,first_name,last_name,email,company,linkedin,tracking_code,commission_rate,notes)
 values(a.id,a.first_name,a.last_name,lower(trim(a.email)),a.company,a.linkedin,upper(p_tracking_code),20,null) returning id into v_id;
 update public.affiliate_applications set status='approved',reviewed_at=now() where id=a.id;
 return v_id;
end $$;
revoke all on function public.accept_affiliate_application(uuid,text,text) from public,anon;
grant execute on function public.accept_affiliate_application(uuid,text,text) to authenticated;
create function public.claim_affiliate_profile()
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
 select lower(email) into v_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if v_email is null then raise exception 'Verified email required'; end if;
 update public.affiliate_profiles set user_id=auth.uid() where lower(email)=v_email and user_id is null and status='active';
end $$;
revoke all on function public.claim_affiliate_profile() from public,anon;
grant execute on function public.claim_affiliate_profile() to authenticated;
-- Referrals from a verified supplier submitting their own contact details.
create function public.submit_supplier_referral(p_code text,p_company text,p_name text,p_type text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text; v_affiliate uuid;
begin
 select lower(email) into v_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if v_email is null then raise exception 'Verified email required'; end if;
 if length(trim(p_company)) not between 2 and 160 or length(trim(p_name)) not between 2 and 120 or length(trim(p_type)) not between 2 and 80 then raise exception 'Invalid details'; end if;
 select id into v_affiliate from public.affiliate_profiles where tracking_code=upper(p_code) and status='active' and lower(email)<>v_email;
 if v_affiliate is null then raise exception 'Referral unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_email,0));
 if exists(select 1 from public.affiliate_introductions where lower(contact_email)=v_email and status not in ('lost','duplicate')) then raise exception 'Contact already registered; contact TravelIQ for assistance'; end if;
 insert into public.affiliate_introductions(affiliate_id,supplier_company,contact_name,contact_email,supplier_type)
 values(v_affiliate,trim(p_company),trim(p_name),v_email,trim(p_type));
end $$;
revoke all on function public.submit_supplier_referral(text,text,text,text) from public,anon;
grant execute on function public.submit_supplier_referral(text,text,text,text) to authenticated;
drop policy affiliate_insert_introductions on public.affiliate_introductions;
create policy affiliate_insert_introductions on public.affiliate_introductions for insert to authenticated with check (
 status='registered' and subscription_type is null and subscription_value is null and signed_at is null and first_payment_at is null and admin_notes is null and assigned_to is null
 and exists(select 1 from public.affiliate_profiles p where p.id=affiliate_id and p.user_id=auth.uid() and p.status='active' and lower(p.email)<>lower(contact_email))
);
-- Ensure the review works from the checked-in baseline as well as deployed admin policy variants.
create policy founding_admin_read_profiles on public.affiliate_profiles for select to authenticated using (public.is_admin());
create policy founding_admin_update_profiles on public.affiliate_profiles for update to authenticated using (public.is_admin()) with check(public.is_admin());
create policy founding_admin_read_introductions on public.affiliate_introductions for select to authenticated using (public.is_admin());
create policy founding_admin_update_introductions on public.affiliate_introductions for update to authenticated using (public.is_admin()) with check(public.is_admin());
-- Payment reference is a unique receipt/invoice ID, NOT the payout reference.
alter table public.affiliate_commissions add column supplier_payment_reference text unique;
alter table public.affiliate_commissions add column supplier_paid_at timestamptz;
revoke all on function public.record_affiliate_commission(uuid,text,text,numeric,date) from public,anon,authenticated;
create function public.record_confirmed_affiliate_payment(p_id uuid,p_reference text,p_net numeric,p_paid_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.affiliate_introductions%rowtype; a public.affiliate_profiles%rowtype; v_id uuid;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required'; end if;
 if p_reference is null or length(trim(p_reference)) not between 3 and 120 or p_net is null or p_net<=0 or p_net>99999999 or p_paid_at is null or p_paid_at>now() then raise exception 'Valid received GBP payment required'; end if;
 select * into i from public.affiliate_introductions where id=p_id and status='signed' and subscription_type in ('monthly','annual') for update;
 if not found then raise exception 'Signed subscription required'; end if;
 select * into a from public.affiliate_profiles where id=i.affiliate_id and status='active';
 if not found then raise exception 'Active affiliate required'; end if;
 insert into public.affiliate_commissions(affiliate_id,introduction_id,period_label,subscription_type,subscription_value,commission_rate,commission_amount,due_date,supplier_payment_reference,supplier_paid_at)
 values(a.id,i.id,to_char(p_paid_at at time zone 'UTC','YYYY-MM-DD'),i.subscription_type,round(p_net,2),a.commission_rate,round(round(p_net,2)*a.commission_rate/100,2),(p_paid_at at time zone 'UTC')::date+30,trim(p_reference),p_paid_at)
 returning id into v_id;
 update public.affiliate_introductions set first_payment_at=coalesce(first_payment_at,p_paid_at) where id=i.id;
 return v_id;
end $$;
revoke all on function public.record_confirmed_affiliate_payment(uuid,text,numeric,timestamptz) from public,anon;
grant execute on function public.record_confirmed_affiliate_payment(uuid,text,numeric,timestamptz) to authenticated;
-- Prevent approval during the hold, preserve payment evidence and require a payout reference.
create function public.guard_affiliate_payment_update() returns trigger language plpgsql set search_path='' as $$
begin
 if new.affiliate_id is distinct from old.affiliate_id or new.introduction_id is distinct from old.introduction_id or
 new.subscription_value is distinct from old.subscription_value or new.commission_amount is distinct from old.commission_amount or
 new.commission_rate is distinct from old.commission_rate or new.supplier_payment_reference is distinct from old.supplier_payment_reference or
 new.supplier_paid_at is distinct from old.supplier_paid_at or new.due_date is distinct from old.due_date then raise exception 'Payment evidence is immutable'; end if;
 if new.status is distinct from old.status then
 if new.status='approved' then
 if old.status<>'pending' or old.supplier_payment_reference is null or old.due_date is null or current_date<old.due_date then raise exception 'Verified payment and completed hold required'; end if;
 elsif new.status='paid' then
 if old.status<>'approved' or nullif(trim(new.payment_reference),'') is null or new.paid_at is null then raise exception 'Approved commission and payout reference required'; end if;
 elsif new.status='disputed' then
 if old.status not in ('pending','approved','paid') then raise exception 'Invalid dispute'; end if;
 else raise exception 'Invalid commission transition'; end if;
 end if;
 return new;
end $$;
create trigger guard_affiliate_payment_update before update on public.affiliate_commissions for each row execute function public.guard_affiliate_payment_update();
-- Block new raw commission inserts by browser clients; the verified-payment RPC is the writer.
drop policy if exists admin_read_all_commissions on public.affiliate_commissions;
create policy admin_read_commissions on public.affiliate_commissions for select to authenticated using (public.is_admin());
create policy admin_update_commissions on public.affiliate_commissions for update to authenticated using (public.is_admin()) with check(public.is_admin());
-- Prevent old approval-only admin flow, which would leave an orphaned application.
create function public.guard_affiliate_application_status() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='approved' and old.status<>'approved' and not exists(select 1 from public.affiliate_profiles where application_id=old.id) then raise exception 'Use affiliate approval workflow'; end if;
 return new;
end $$;
create trigger guard_affiliate_application_status before update on public.affiliate_applications for each row execute function public.guard_affiliate_application_status();
-- Fix fan-out: commission totals and introduction counts aggregate separately.
create or replace view public.affiliate_summary with (security_invoker=true) as
select p.id,p.first_name||' '||p.last_name as full_name,p.email,p.tier,p.commission_rate,p.status as affiliate_status,p.accepted_at,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id) as total_introductions,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id and i.status='signed') as signed_count,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id and i.status='signed' and i.subscription_type='annual') as annual_count,
 (select count(*) from public.affiliate_introductions i where i.affiliate_id=p.id and i.status='signed' and i.subscription_type='monthly') as monthly_count,
 coalesce((select sum(c.commission_amount) from public.affiliate_commissions c where c.affiliate_id=p.id and c.status in ('approved','paid')),0) as total_commission_earned,
 coalesce((select sum(c.commission_amount) from public.affiliate_commissions c where c.affiliate_id=p.id and c.status='pending'),0) as commission_pending
from public.affiliate_profiles p;
commit;
