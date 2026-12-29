-- Review-only internal ledger and monthly batch preparation. No money movement.
begin;
create table public.affiliate_refund_adjustments(
 id uuid primary key default gen_random_uuid(),
 commission_id uuid not null references public.affiliate_commissions(id),
 refund_reference text not null unique,
 net_refund numeric(10,2) not null check(net_refund>0),
 refunded_at timestamptz not null,
 recorded_by uuid not null,
 recorded_at timestamptz not null default now()
);
create table public.affiliate_payout_batches(
 id uuid primary key default gen_random_uuid(),
 affiliate_id uuid not null references public.affiliate_profiles(id),
 period_start date not null check(period_start=date_trunc('month',period_start)::date),
 amount numeric(12,2) not null check(amount>=50),
 status text not null default 'prepared' check(status in ('prepared','cancelled')),
 prepared_by uuid not null, prepared_at timestamptz not null default now(),
 cancelled_by uuid,cancelled_at timestamptz,cancellation_reason text,
 unique(affiliate_id,period_start),
 check((status='cancelled')=(cancelled_at is not null))
);
create unique index one_prepared_batch_per_affiliate on public.affiliate_payout_batches(affiliate_id) where status='prepared';
create table public.affiliate_payout_batch_items(
 batch_id uuid not null references public.affiliate_payout_batches(id),
 commission_id uuid not null references public.affiliate_commissions(id),
 amount numeric(10,2) not null check(amount>0),
 primary key(batch_id,commission_id)
);
-- Active allocations are distinct from immutable item history. Cancelling releases
-- these, not historical items. No receipt can be reserved in two batches.
create table public.affiliate_payout_reservations(
 commission_id uuid primary key references public.affiliate_commissions(id),
 batch_id uuid not null references public.affiliate_payout_batches(id)
);
alter table public.affiliate_refund_adjustments enable row level security;
alter table public.affiliate_payout_batches enable row level security;
alter table public.affiliate_payout_batch_items enable row level security;
alter table public.affiliate_payout_reservations enable row level security;
revoke all on public.affiliate_refund_adjustments,public.affiliate_payout_batches,public.affiliate_payout_batch_items,public.affiliate_payout_reservations from public,anon,authenticated;
grant select on public.affiliate_refund_adjustments,public.affiliate_payout_batches,public.affiliate_payout_batch_items,public.affiliate_payout_reservations to authenticated;
create policy refund_admin_read on public.affiliate_refund_adjustments for select to authenticated using(public.is_admin());
create policy batch_admin_read on public.affiliate_payout_batches for select to authenticated using(public.is_admin());
create policy batch_item_admin_read on public.affiliate_payout_batch_items for select to authenticated using(public.is_admin());
create policy reservation_admin_read on public.affiliate_payout_reservations for select to authenticated using(public.is_admin());
-- All monetary mutations acquire the same transaction-scoped advisory lock after
-- the activation share lock. This intentionally serializes low-volume review work.
create function public.lock_affiliate_settlement() returns void language plpgsql security definer set search_path='' as $$ begin
 perform public.require_programme_open('affiliate');
 perform pg_advisory_xact_lock(762902);
end $$;
revoke all on function public.lock_affiliate_settlement() from public,anon,authenticated;
create function public.cancel_prepared_batch_internal(p_batch uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$ begin
 update public.affiliate_payout_batches set status='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),cancellation_reason=left(p_reason,250) where id=p_batch and status='prepared';
 if found then delete from public.affiliate_payout_reservations where batch_id=p_batch; end if;
end $$;
revoke all on function public.cancel_prepared_batch_internal(uuid,text) from public,anon,authenticated;
create function public.cancel_affiliate_payout(p_batch uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 perform public.lock_affiliate_settlement();
 if p_reason is null or length(trim(p_reason)) not between 5 and 250 then raise exception 'Cancellation reason required';end if;
 if not exists(select 1 from public.affiliate_payout_batches where id=p_batch) then raise exception 'Unknown batch';end if;
 perform public.cancel_prepared_batch_internal(p_batch,trim(p_reason));
end $$;
revoke all on function public.cancel_affiliate_payout(uuid,text) from public,anon,authenticated;
grant execute on function public.cancel_affiliate_payout(uuid,text) to authenticated;
-- Verified net GBP refunds are immutable and idempotent by receipt reference.
-- Only exact repeated input is accepted. Partial sums cannot exceed the original
-- net subscription receipt; the commission is rounded after total refund reduction.
create function public.record_affiliate_refund(p_commission uuid,p_reference text,p_net numeric,p_refunded_at timestamptz) returns uuid language plpgsql security definer set search_path='' as $$ declare c public.affiliate_commissions%rowtype;existing public.affiliate_refund_adjustments%rowtype;rid uuid;total numeric;bid uuid;begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 perform public.lock_affiliate_settlement();
 if p_reference is null or length(trim(p_reference)) not between 3 and 120 or p_net is null or p_net<=0 or p_net<>round(p_net,2) or p_refunded_at is null or p_refunded_at>now() then raise exception 'Verified net refund reference, amount and date required';end if;
 select * into existing from public.affiliate_refund_adjustments where refund_reference=trim(p_reference);
 if found then
  if existing.commission_id=p_commission and existing.net_refund=p_net and existing.refunded_at=p_refunded_at then return existing.id;end if;
  raise exception 'Conflicting refund reference';
 end if;
 select * into c from public.affiliate_commissions where id=p_commission;
 if not found or c.supplier_payment_reference is null or c.supplier_paid_at is null or (p_refunded_at at time zone 'UTC')::date<(c.supplier_paid_at at time zone 'UTC')::date then raise exception 'Confirmed receipt and valid refund date required';end if;
 select coalesce(sum(net_refund),0) into total from public.affiliate_refund_adjustments where commission_id=c.id;
 if total+p_net>c.subscription_value then raise exception 'Refund exceeds original net receipt';end if;
 insert into public.affiliate_refund_adjustments(commission_id,refund_reference,net_refund,refunded_at,recorded_by) values(c.id,trim(p_reference),p_net,p_refunded_at,auth.uid()) returning id into rid;
 select batch_id into bid from public.affiliate_payout_reservations where commission_id=c.id;
 if found then perform public.cancel_prepared_batch_internal(bid,'Refund adjustment invalidated prepared snapshot');end if;
 -- A refund of a historical paid commission needs an actual recovery ledger.
 -- Future preparation for that affiliate remains blocked until separately reconciled.
 if c.status='paid' or c.paid_at is not null then
   for bid in select id from public.affiliate_payout_batches where affiliate_id=c.affiliate_id and status='prepared' loop perform public.cancel_prepared_batch_internal(bid,'Historical paid refund requires reconciliation');end loop;
 end if;
 return rid;
end $$;
revoke all on function public.record_affiliate_refund(uuid,text,numeric,timestamptz) from public,anon,authenticated;
grant execute on function public.record_affiliate_refund(uuid,text,numeric,timestamptz) to authenticated;
-- Read-only authoritative effective receipt amount. Not directly callable by browser.
create function public.net_affiliate_commission(p_commission uuid) returns numeric language sql stable security definer set search_path='' as $$
 select round(greatest(0,c.subscription_value-coalesce((select sum(r.net_refund) from public.affiliate_refund_adjustments r where r.commission_id=c.id),0))*0.20,2)
 from public.affiliate_commissions c where c.id=p_commission and c.supplier_payment_reference is not null and c.supplier_paid_at is not null and c.commission_rate=20
$$;
revoke all on function public.net_affiliate_commission(uuid) from public,anon,authenticated;
create function public.affiliate_requires_reconciliation(p_affiliate uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.affiliate_commissions c where c.affiliate_id=p_affiliate and (c.status='paid' or c.paid_at is not null) and (c.supplier_payment_reference is null or c.supplier_paid_at is null or c.commission_rate<>20 or exists(select 1 from public.affiliate_refund_adjustments r where r.commission_id=c.id)))
$$;
revoke all on function public.affiliate_requires_reconciliation(uuid) from public,anon,authenticated;
-- One deterministic batch per affiliate for the latest fully finished UTC month.
-- All earlier cleared, approved, unreserved amounts accumulate; cancelled batches
-- cannot be recreated in that period, so balances carry forward to the next cycle.
create function public.prepare_affiliate_payout(p_affiliate uuid,p_period date) returns jsonb language plpgsql security definer set search_path='' as $$ declare bid uuid;st text;total numeric;cutoff date;begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 perform public.lock_affiliate_settlement();
 if p_period is null or p_period<>(date_trunc('month',now() at time zone 'UTC')-interval '1 month')::date then raise exception 'Use the latest completed UTC month';end if;
 select id,status,amount into bid,st,total from public.affiliate_payout_batches where affiliate_id=p_affiliate and period_start=p_period;
 if found then return jsonb_build_object('batch_id',bid,'status',st,'amount',total);end if;
 if not exists(select 1 from public.affiliate_profiles where id=p_affiliate and status='active' and user_id is not null) then raise exception 'Active verified affiliate required';end if;
 if public.affiliate_requires_reconciliation(p_affiliate) then raise exception 'Historical paid refund reconciliation required';end if;
 if exists(select 1 from public.affiliate_payout_batches where affiliate_id=p_affiliate and status='prepared') then raise exception 'Existing prepared batch requires review or cancellation';end if;
 cutoff:=(p_period+interval '1 month')::date;
 select coalesce(sum(public.net_affiliate_commission(c.id)),0) into total from public.affiliate_commissions c join public.affiliate_introductions i on i.id=c.introduction_id
 where c.affiliate_id=p_affiliate and i.affiliate_id=p_affiliate and i.status='signed' and c.status='approved' and c.paid_at is null and c.payment_reference is null
 and c.due_date<cutoff and c.supplier_paid_at<(cutoff::timestamp at time zone 'UTC') and not exists(select 1 from public.affiliate_payout_reservations r where r.commission_id=c.id);
 if total<50 then return jsonb_build_object('status','carry_forward','amount',total);end if;
 insert into public.affiliate_payout_batches(affiliate_id,period_start,amount,prepared_by) values(p_affiliate,p_period,total,auth.uid()) returning id into bid;
 insert into public.affiliate_payout_batch_items(batch_id,commission_id,amount)
 select bid,c.id,public.net_affiliate_commission(c.id) from public.affiliate_commissions c join public.affiliate_introductions i on i.id=c.introduction_id
 where c.affiliate_id=p_affiliate and i.affiliate_id=p_affiliate and i.status='signed' and c.status='approved' and c.paid_at is null and c.payment_reference is null
 and c.due_date<cutoff and c.supplier_paid_at<(cutoff::timestamp at time zone 'UTC') and public.net_affiliate_commission(c.id)>0 and not exists(select 1 from public.affiliate_payout_reservations r where r.commission_id=c.id);
 insert into public.affiliate_payout_reservations(commission_id,batch_id) select commission_id,bid from public.affiliate_payout_batch_items where batch_id=bid;
 return jsonb_build_object('batch_id',bid,'status','prepared','amount',total);
end $$;
revoke all on function public.prepare_affiliate_payout(uuid,date) from public,anon,authenticated;
grant execute on function public.prepare_affiliate_payout(uuid,date) to authenticated;
-- If a receipt, referral or affiliate becomes ineligible, invalidate all impacted
-- prepared snapshots atomically rather than leave an export payable.
create function public.invalidate_affiliate_snapshot() returns trigger language plpgsql security definer set search_path='' as $$ declare bid uuid;begin
 if tg_table_name='affiliate_commissions' then
   if new.status is distinct from old.status then
    perform pg_advisory_xact_lock(762902);
    for bid in select batch_id from public.affiliate_payout_reservations where commission_id=old.id loop perform public.cancel_prepared_batch_internal(bid,'Commission status changed');end loop;
   end if;
 elsif tg_table_name='affiliate_introductions' then
   if new.affiliate_id is distinct from old.affiliate_id then raise exception 'Referral attribution is immutable';end if;
   if new.status is distinct from old.status or new.supplier_company is distinct from old.supplier_company or new.contact_email is distinct from old.contact_email or new.subscription_type is distinct from old.subscription_type then
    perform pg_advisory_xact_lock(762902);
    for bid in select distinct r.batch_id from public.affiliate_payout_reservations r join public.affiliate_commissions c on c.id=r.commission_id where c.introduction_id=old.id loop perform public.cancel_prepared_batch_internal(bid,'Supplier eligibility changed');end loop;
   end if;
 elsif tg_table_name='affiliate_profiles' then
   if old.user_id is not null and new.user_id is not null and new.user_id is distinct from old.user_id then raise exception 'Claimed affiliate identity is immutable';end if;
   if new.status is distinct from old.status or new.user_id is distinct from old.user_id then
    perform pg_advisory_xact_lock(762902);
    for bid in select id from public.affiliate_payout_batches where affiliate_id=old.id and status='prepared' loop perform public.cancel_prepared_batch_internal(bid,'Affiliate eligibility changed');end loop;
   end if;
 end if;
 return new;
end $$;
revoke all on function public.invalidate_affiliate_snapshot() from public,anon,authenticated;
create trigger zzzz_invalidate_commission_snapshot before update on public.affiliate_commissions for each row execute function public.invalidate_affiliate_snapshot();
create trigger zzzz_invalidate_referral_snapshot before update on public.affiliate_introductions for each row execute function public.invalidate_affiliate_snapshot();
create trigger zzzz_invalidate_affiliate_snapshot before update on public.affiliate_profiles for each row execute function public.invalidate_affiliate_snapshot();
-- Only own account or admin may access projected aggregate and batch history. No
-- refund references or other suppliers' data are returned to affiliates.
create function public.affiliate_settlement_summary(p_affiliate uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$ declare a public.affiliate_profiles%rowtype;pending numeric;available numeric;reserved numeric;paid numeric;history jsonb;blocked boolean;begin
 select * into a from public.affiliate_profiles where id=p_affiliate;
 if auth.uid() is null or a.id is null or (a.user_id is distinct from auth.uid() and not public.is_admin()) then raise exception 'Affiliate access required';end if;
 blocked:=public.affiliate_requires_reconciliation(p_affiliate) or a.status<>'active' or a.user_id is null;
 select coalesce(sum(public.net_affiliate_commission(c.id)) filter(where c.status='pending' or (c.status='approved' and c.due_date>(now() at time zone 'UTC')::date)),0),
 coalesce(sum(public.net_affiliate_commission(c.id)) filter(where c.status='approved' and c.due_date<=(now() at time zone 'UTC')::date and i.status='signed' and r.commission_id is null and c.paid_at is null and c.payment_reference is null),0),
 coalesce(sum(c.commission_amount) filter(where c.status='paid'),0)
 into pending,available,paid
 from public.affiliate_commissions c join public.affiliate_introductions i on i.id=c.introduction_id left join public.affiliate_payout_reservations r on r.commission_id=c.id where c.affiliate_id=p_affiliate;
 select coalesce(sum(amount),0) into reserved from public.affiliate_payout_batches where affiliate_id=p_affiliate and status='prepared';
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'period_start',period_start,'amount',amount,'status',status,'prepared_at',prepared_at,'cancelled_at',cancelled_at) order by period_start desc),'[]'::jsonb) into history from public.affiliate_payout_batches where affiliate_id=p_affiliate;
 return jsonb_build_object('pending',pending,'available',case when blocked then 0 else available end,'reserved',reserved,'historical_paid',paid,'reconciliation_required',blocked,'history',history);
end $$;
revoke all on function public.affiliate_settlement_summary(uuid) from public,anon,authenticated;
grant execute on function public.affiliate_settlement_summary(uuid) to authenticated;
commit;
