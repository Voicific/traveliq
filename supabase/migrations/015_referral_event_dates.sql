-- Record verified occurrence times separately from the administrator's entry time.
-- Never silently rewrite a timely contract or acceptance as a later event.
begin;
create table public.affiliate_referral_events (
  id uuid primary key default gen_random_uuid(),
  introduction_id uuid not null references public.affiliate_introductions(id) on delete cascade,
  event_type text not null check(event_type in ('accepted','extended','signed')),
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null,
  evidence_reference text not null check(length(trim(evidence_reference)) between 8 and 250),
  check(occurred_at <= recorded_at)
);
create unique index affiliate_referral_single_event on public.affiliate_referral_events(introduction_id,event_type) where event_type in ('accepted','signed');
alter table public.affiliate_referral_events enable row level security;
revoke all on public.affiliate_referral_events from public,anon,authenticated;
grant select on public.affiliate_referral_events to authenticated;
create policy referral_events_admin_read on public.affiliate_referral_events for select to authenticated using(public.is_admin());

-- The signed timestamp can only be set by the verified-signature RPC, not a
-- direct admin status update or a caller's browser clock.
revoke update(signed_at) on public.affiliate_introductions from authenticated;
create or replace function public.guard_founding_referral() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if tg_op='INSERT' then
  if not exists(select 1 from public.affiliate_profiles p where p.id=new.affiliate_id and p.founding_slot is not null and p.status='active') then raise exception 'Approved Founding 50 affiliate required';end if;
  if new.accepted_at is not null or new.protected_until is not null or new.acceptance_reference is not null or new.last_extension_reference is not null or new.status<>'registered' or new.signed_at is not null then raise exception 'Referral must begin pending written acceptance';end if;
 else
  if new.affiliate_id is distinct from old.affiliate_id or new.supplier_company is distinct from old.supplier_company or new.contact_email is distinct from old.contact_email then raise exception 'Referral identity is immutable';end if;
  if old.status='signed' and (new.status is distinct from old.status or new.signed_at is distinct from old.signed_at) then raise exception 'Signed attribution is immutable; reconcile cancellations through separate payment eligibility';end if;
  if new.status='signed' and old.status<>'signed' then
    if old.status in ('lost','duplicate') or new.accepted_at is null or new.signed_at is null
       or new.signed_at<new.accepted_at or new.signed_at>new.protected_until or new.signed_at>now()
       or not exists(select 1 from public.affiliate_referral_events e where e.introduction_id=new.id and e.event_type='signed' and e.occurred_at=new.signed_at)
    then raise exception 'Use verified signature with evidence and a date inside written protection';end if;
  elsif new.signed_at is distinct from old.signed_at then raise exception 'Signed time may only be set by verified signature';
  elsif new.status is distinct from old.status and new.status not in ('registered','lost','duplicate') and old.status<>'signed' then
    if old.status in ('lost','duplicate') or new.accepted_at is null or new.protected_until<now() then raise exception 'Current written referral acceptance required';end if;
  end if;
 end if;
 return new;
end $$;

drop function public.accept_founding_referral(uuid,text);
drop function public.extend_founding_referral(uuid,text);
create function public.accept_founding_referral(p_id uuid,p_reference text,p_occurred_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare i public.affiliate_introductions%rowtype;
begin
 perform public.require_programme_open('affiliate');
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 if p_reference is null or length(trim(p_reference)) not between 8 and 250 then raise exception 'Record written acceptance reference';end if;
 select * into i from public.affiliate_introductions where id=p_id and status='registered' and accepted_at is null for update;
 if not found or not exists(select 1 from public.affiliate_profiles p where p.id=i.affiliate_id and p.founding_slot is not null and p.status='active') then raise exception 'Pending eligible introduction required';end if;
 if p_occurred_at is null or p_occurred_at<i.registered_at or p_occurred_at>now() then raise exception 'Actual written acceptance time must follow registration and not be in the future';end if;
 insert into public.affiliate_referral_events(introduction_id,event_type,occurred_at,recorded_by,evidence_reference)
 values(i.id,'accepted',p_occurred_at,auth.uid(),trim(p_reference));
 update public.affiliate_introductions set accepted_at=p_occurred_at,protected_until=p_occurred_at+interval '180 days',acceptance_reference=trim(p_reference) where id=i.id;
end $$;

create function public.extend_founding_referral(p_id uuid,p_reference text,p_occurred_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare i public.affiliate_introductions%rowtype;
begin
 perform public.require_programme_open('affiliate');
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 if p_reference is null or length(trim(p_reference)) not between 8 and 250 then raise exception 'Record ongoing discussions and written extension reference';end if;
 select * into i from public.affiliate_introductions where id=p_id and status in ('registered','contacted','demo_scheduled','demo_done','proposal_sent') and accepted_at is not null for update;
 if not found or not exists(select 1 from public.affiliate_profiles p where p.id=i.affiliate_id and p.founding_slot is not null and p.status='active') then raise exception 'Protected unsold introduction required';end if;
 if p_occurred_at is null or p_occurred_at<i.accepted_at or p_occurred_at>i.protected_until or p_occurred_at>now()
 or exists(select 1 from public.affiliate_referral_events e where e.introduction_id=i.id and e.event_type='extended' and e.occurred_at>=p_occurred_at)
 then raise exception 'Extension must have been agreed in writing within the existing protection period';end if;
 insert into public.affiliate_referral_events(introduction_id,event_type,occurred_at,recorded_by,evidence_reference)
 values(i.id,'extended',p_occurred_at,auth.uid(),trim(p_reference));
 update public.affiliate_introductions set protected_until=greatest(i.protected_until,p_occurred_at+interval '180 days'),last_extension_reference=trim(p_reference) where id=i.id;
end $$;

create function public.record_founding_signature(p_id uuid,p_reference text,p_occurred_at timestamptz,p_subscription_type text,p_subscription_value numeric) returns void
language plpgsql security definer set search_path='' as $$
declare i public.affiliate_introductions%rowtype;
begin
 perform public.require_programme_open('affiliate');
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 if p_reference is null or length(trim(p_reference)) not between 8 and 250 then raise exception 'Signed contract evidence reference required';end if;
 if p_subscription_type is null or p_subscription_type not in ('monthly','annual') or (p_subscription_value is not null and (p_subscription_value<=0 or p_subscription_value>99999999)) then raise exception 'Valid subscription details required';end if;
 select * into i from public.affiliate_introductions where id=p_id and status in ('registered','contacted','demo_scheduled','demo_done','proposal_sent') and accepted_at is not null for update;
 if not found or not exists(select 1 from public.affiliate_profiles p where p.id=i.affiliate_id and p.founding_slot is not null and p.status='active') then raise exception 'Protected unsigned introduction required';end if;
 if p_occurred_at is null or p_occurred_at<i.accepted_at or p_occurred_at>i.protected_until or p_occurred_at>now() then raise exception 'Actual contract signature must be inside written protection and not in the future';end if;
 insert into public.affiliate_referral_events(introduction_id,event_type,occurred_at,recorded_by,evidence_reference)
 values(i.id,'signed',p_occurred_at,auth.uid(),trim(p_reference));
 update public.affiliate_introductions set status='signed',signed_at=p_occurred_at,subscription_type=p_subscription_type,subscription_value=p_subscription_value where id=i.id;
end $$;

revoke all on function public.accept_founding_referral(uuid,text,timestamptz),public.extend_founding_referral(uuid,text,timestamptz),public.record_founding_signature(uuid,text,timestamptz,text,numeric) from public,anon,authenticated;
grant execute on function public.accept_founding_referral(uuid,text,timestamptz),public.extend_founding_referral(uuid,text,timestamptz),public.record_founding_signature(uuid,text,timestamptz,text,numeric) to authenticated;
commit;
