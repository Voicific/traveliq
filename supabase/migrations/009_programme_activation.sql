-- Closed by default. Review only; never activate without separately approved terms.
begin;
create table public.programme_activation(
 programme text primary key check(programme in ('beta','affiliate')),
 is_open boolean not null default false,
 terms_version text, approval_reference text, approved_by uuid, approved_at timestamptz,
 check(not is_open or (terms_version='founding-v1' and approval_reference is not null and approved_by is not null and approved_at is not null))
);
insert into public.programme_activation(programme) values('beta'),('affiliate');
create table public.programme_activation_events(
 id uuid primary key default gen_random_uuid(), programme text not null check(programme in ('beta','affiliate')),
 is_open boolean not null, terms_version text, approval_reference text not null,
 actor_id uuid not null, changed_at timestamptz not null default now()
);
alter table public.programme_activation enable row level security;
alter table public.programme_activation_events enable row level security;
revoke all on public.programme_activation,public.programme_activation_events from public,anon,authenticated;
grant select on public.programme_activation,public.programme_activation_events to authenticated;
create policy activation_admin_read on public.programme_activation for select to authenticated using(public.is_admin());
create policy activation_events_admin_read on public.programme_activation_events for select to authenticated using(public.is_admin());
-- No browser role can edit the release flag or audit trail. An actual authenticated
-- admin records an explicit current terms approval reference; it must refer to owner approval.
create function public.set_programme_activation(p_programme text,p_open boolean,p_terms_version text,p_approval_reference text)
returns void language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 if p_programme not in ('beta','affiliate') or p_programme is null or p_open is null then raise exception 'Invalid programme activation';end if;
 if p_approval_reference is null or length(trim(p_approval_reference)) not between 8 and 250 then raise exception 'Record an approval or closure reference';end if;
 if p_open and p_terms_version is distinct from 'founding-v1' then raise exception 'Current programme terms approval required';end if;
 update public.programme_activation set is_open=p_open,terms_version=case when p_open then p_terms_version end,approval_reference=case when p_open then trim(p_approval_reference) end,approved_by=case when p_open then auth.uid() end,approved_at=case when p_open then now() end where programme=p_programme;
 insert into public.programme_activation_events(programme,is_open,terms_version,approval_reference,actor_id) values(p_programme,p_open,p_terms_version,trim(p_approval_reference),auth.uid());
end $$;
revoke all on function public.set_programme_activation(text,boolean,text,text) from public,anon,authenticated;
grant execute on function public.set_programme_activation(text,boolean,text,text) to authenticated;
-- Only the two boolean flags are visible publicly. Approval record/actor stays admin-only.
create function public.programme_open_flags() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(programme,is_open),'{}'::jsonb) from public.programme_activation;
$$;
revoke all on function public.programme_open_flags() from public,anon,authenticated;
grant execute on function public.programme_open_flags() to anon,authenticated;
-- Share lock means a close cannot race with a transaction already admitted by the gate.
create function public.require_programme_open(p_programme text) returns void language plpgsql security definer set search_path='' as $$ declare enabled boolean;begin
 select is_open and terms_version='founding-v1' into enabled from public.programme_activation where programme=p_programme for share;
 if enabled is distinct from true then raise exception 'Programme is not open'; end if;
end $$;
revoke all on function public.require_programme_open(text) from public,anon,authenticated;
create function public.guard_programme_write() returns trigger language plpgsql security definer set search_path='' as $$ begin
 -- Preserve privacy deletion via genuine FK SET NULL cascades even while closed.
 if tg_op='UPDATE' and tg_table_name='affiliate_profiles' then
   if pg_trigger_depth()>1 and old.user_id is not null and new.user_id is null and (to_jsonb(old)-'user_id'-'updated_at')=(to_jsonb(new)-'user_id'-'updated_at') and not exists(select 1 from auth.users where id=old.user_id) then return new;end if;
   if pg_trigger_depth()>1 and old.application_id is not null and new.application_id is null and (to_jsonb(old)-'application_id'-'updated_at')=(to_jsonb(new)-'application_id'-'updated_at') and not exists(select 1 from public.affiliate_applications where id=old.application_id) then return new;end if;
 end if;
 perform public.require_programme_open(tg_argv[0]);return new;
end $$;
revoke all on function public.guard_programme_write() from public,anon,authenticated;
-- Row gates cover all RPC internals, raw legacy REST writes, and privileged manual
-- accounting mutations. Direct client deletions/truncation are disallowed; normal
-- auth account FK deletion remains possible and does not reopen five reward slots.
create trigger programme_beta_gate before insert or update on public.beta_applications for each row execute function public.guard_programme_write('beta');
create trigger programme_voucher_gate before insert or update on public.beta_reward_allocations for each row execute function public.guard_programme_write('beta');
create trigger programme_affiliate_application_gate before insert or update on public.affiliate_applications for each row execute function public.guard_programme_write('affiliate');
create trigger programme_affiliate_profile_gate before insert or update on public.affiliate_profiles for each row execute function public.guard_programme_write('affiliate');
create trigger programme_affiliate_intro_gate before insert or update on public.affiliate_introductions for each row execute function public.guard_programme_write('affiliate');
create trigger programme_affiliate_payment_gate before insert or update on public.affiliate_commissions for each row execute function public.guard_programme_write('affiliate');
revoke delete,truncate on public.beta_applications,public.beta_reward_allocations,public.affiliate_applications,public.affiliate_profiles,public.affiliate_introductions,public.affiliate_commissions from public,anon,authenticated;
-- Keep explicit gates in public RPCs as well, including no-op calls. Preserve
-- original authorization and business validations verbatim from migration 007.
create or replace function public.apply_founding_beta(p_name text,p_company text,p_role text,p_country text,p_voucher text,p_affiliate boolean,p_terms boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
 perform public.require_programme_open('beta');
 select email into v_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if v_email is null or p_terms is distinct from true then raise exception 'Verified email and terms acceptance required'; end if;
 insert into public.beta_applications(user_id,email,full_name,company,role,country,voucher_choice,affiliate_interest)
 values(auth.uid(),v_email,trim(p_name),trim(p_company),trim(p_role),trim(p_country),p_voucher,coalesce(p_affiliate,false));
end $$;
create or replace function public.submit_beta_feedback(p_feedback jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 perform public.require_programme_open('beta');
 if auth.uid() is null or p_feedback is null or jsonb_typeof(p_feedback) <> 'object' or pg_column_size(p_feedback)>12000
 or coalesce(p_feedback->>'tasks','') <> 'complete'
 or length(coalesce(p_feedback->>'experience',''))<20
 or length(coalesce(p_feedback->>'issues',''))<3
 or coalesce(p_feedback->>'rating','') not in ('1','2','3','4','5') then raise exception 'Complete all feedback fields'; end if;
 update public.beta_applications set feedback=p_feedback,status='feedback_received' where user_id=auth.uid() and status='selected';
 if not found then raise exception 'No selected beta application'; end if;
end $$;
create or replace function public.manage_beta(p_id uuid,p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_slot smallint;
begin
 perform public.require_programme_open('beta');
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
create or replace function public.accept_affiliate_application(p_application_id uuid,p_tracking_code text,p_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.affiliate_applications%rowtype; v_id uuid;
begin
 perform public.require_programme_open('affiliate');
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
create or replace function public.claim_affiliate_profile()
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
 perform public.require_programme_open('affiliate');
 select lower(email) into v_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if v_email is null then raise exception 'Verified email required'; end if;
 update public.affiliate_profiles set user_id=auth.uid() where lower(email)=v_email and user_id is null and status='active';
end $$;
create or replace function public.submit_supplier_referral(p_code text,p_company text,p_name text,p_type text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text; v_affiliate uuid;
begin
 perform public.require_programme_open('affiliate');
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
create or replace function public.record_confirmed_affiliate_payment(p_id uuid,p_reference text,p_net numeric,p_paid_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.affiliate_introductions%rowtype; a public.affiliate_profiles%rowtype; v_id uuid;
begin
 perform public.require_programme_open('affiliate');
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
commit;
