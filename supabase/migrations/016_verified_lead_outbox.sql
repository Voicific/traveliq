-- Verified-email beta enquiries and durable, separate notification status.
-- No browser role can write a lead, read another user's details or send mail.
begin;
create table public.verified_leads (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 received_at timestamptz not null default now(),
 lead_type text not null check(lead_type in ('Demo Request','Contact Inquiry','AI Lead Capture','Newsletter')),
 email text not null,
 name text not null check(length(name) between 2 and 150),
 company text not null check(length(company) between 2 and 200),
 plan text check(length(plan)<=80),
 message text check(length(message)<=1200),
 supplier_type text check(length(supplier_type)<=80),
 unique(user_id,id)
);
create index verified_leads_user_received on public.verified_leads(user_id,received_at desc);
alter table public.verified_leads enable row level security;
revoke all on public.verified_leads from public,anon,authenticated;
grant select on public.verified_leads to authenticated;
create policy verified_leads_admin_read on public.verified_leads for select to authenticated using(public.is_admin());

create table public.lead_notification_outbox(
 lead_id uuid primary key references public.verified_leads(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','sending','retry','sent','needs_review')),
 created_at timestamptz not null default now(),
 first_attempt_at timestamptz,
 next_attempt_at timestamptz not null default now(),
 lease_until timestamptz,
 lease_token uuid,
 attempts int not null default 0 check(attempts>=0),
 provider_id text,
 accepted_at timestamptz,
 last_error_code text
);
alter table public.lead_notification_outbox enable row level security;
revoke all on public.lead_notification_outbox from public,anon,authenticated;
grant select on public.lead_notification_outbox to authenticated;
create policy lead_outbox_admin_read on public.lead_notification_outbox for select to authenticated using(public.is_admin());

create function public.submit_verified_lead(p_id uuid,p_type text,p_email text,p_name text,p_company text,p_plan text,p_message text,p_supplier_type text,p_consent boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_email text; existing public.verified_leads%rowtype;
begin
 select lower(trim(email)) into v_email from auth.users where id=v_uid and email_confirmed_at is not null;
 if v_email is null or v_email is distinct from lower(trim(p_email)) then raise exception 'Sign in with the verified email used for the enquiry';end if;
 if p_id is null or p_consent is distinct from true or p_type is null or p_type not in ('Demo Request','Contact Inquiry','AI Lead Capture','Newsletter')
 or p_name is null or length(trim(p_name)) not between 2 and 150 or p_company is null or length(trim(p_company)) not between 2 and 200
 or length(p_plan)>80 or length(p_message)>1200 or length(p_supplier_type)>80 then raise exception 'Invalid or unconfirmed enquiry';end if;
 -- Serialize both same-user retries and quotas, then check stable ID before rate limit.
 perform pg_advisory_xact_lock(hashtextextended(v_uid::text,3871));
 select * into existing from public.verified_leads where id=p_id;
 if found then
  if existing.user_id is distinct from v_uid or existing.lead_type is distinct from p_type or existing.email is distinct from v_email or existing.name is distinct from trim(p_name) or existing.company is distinct from trim(p_company) or existing.plan is distinct from nullif(trim(p_plan),'') or existing.message is distinct from nullif(trim(p_message),'') or existing.supplier_type is distinct from nullif(trim(p_supplier_type),'') then raise exception 'Submission ID conflict';end if;
  return existing.id;
 end if;
 if (select count(*) from public.verified_leads where user_id=v_uid and received_at>=now()-interval '24 hours')>=5 then raise exception 'Daily enquiry limit reached';end if;
 insert into public.verified_leads(id,user_id,lead_type,email,name,company,plan,message,supplier_type) values(p_id,v_uid,p_type,v_email,trim(p_name),trim(p_company),nullif(trim(p_plan),''),nullif(trim(p_message),''),nullif(trim(p_supplier_type),''));
 insert into public.lead_notification_outbox(lead_id) values(p_id);
 return p_id;
end $$;
revoke all on function public.submit_verified_lead(uuid,text,text,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.submit_verified_lead(uuid,text,text,text,text,text,text,text,boolean) to authenticated;

-- Only server worker role may claim/acknowledge. Expired ambiguous attempts
-- must be reconciled, never retried outside provider's 24h dedupe window.
create function public.claim_lead_notification() returns table(lead_id uuid,lease_token uuid,lead_type text,attempt int)
language plpgsql security definer set search_path='' as $$
begin
 update public.lead_notification_outbox o set state='needs_review',lease_token=null,lease_until=null,last_error_code='idempotency_window_expired'
 where o.state in ('sending','retry') and o.first_attempt_at<=now()-interval '23 hours' and (o.lease_until is null or o.lease_until<now());
 return query
 with next_item as (
 select o.lead_id from public.lead_notification_outbox o
 where o.state in ('pending','retry','sending') and o.next_attempt_at<=now() and (o.lease_until is null or o.lease_until<now())
 and (o.first_attempt_at is null or o.first_attempt_at>now()-interval '23 hours')
 order by o.created_at for update skip locked limit 1
 ), claimed as (
 update public.lead_notification_outbox o set state='sending',first_attempt_at=coalesce(o.first_attempt_at,now()),lease_until=now()+interval '2 minutes',lease_token=gen_random_uuid(),attempts=o.attempts+1
 from next_item n where o.lead_id=n.lead_id returning o.lead_id,o.lease_token,o.attempts
 ) select c.lead_id,c.lease_token,l.lead_type,c.attempts from claimed c join public.verified_leads l on l.id=c.lead_id;
end $$;
create function public.finish_lead_notification(p_id uuid,p_lease uuid,p_status text,p_provider_id text,p_error text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('sent','retry','needs_review') or (p_status='sent' and (p_provider_id is null or length(p_provider_id) not between 1 and 150))
 or length(p_error)>60 then raise exception 'Invalid notification result';end if;
 update public.lead_notification_outbox o set
 state=p_status,provider_id=case when p_status='sent' then p_provider_id else null end,accepted_at=case when p_status='sent' then now() else null end,
 last_error_code=p_error,lease_token=null,lease_until=null,next_attempt_at=now()+interval '5 minutes'
 where o.lead_id=p_id and o.lease_token=p_lease and o.state='sending';
 return found;
end $$;
revoke all on function public.claim_lead_notification(),public.finish_lead_notification(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_lead_notification(),public.finish_lead_notification(uuid,uuid,text,text,text) to service_role;
commit;
