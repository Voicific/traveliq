-- Commercial operating rules agreed; legal/privacy and production approval separate.
-- No payout mechanism exists in this review. Preserve historical ledger records.
begin;
-- Duplicate claims of an active supplier cannot bypass the verified referral RPC
-- through old raw-table forms. Existing duplicate rows must be reconciled first.
create unique index affiliate_intro_active_email_unique on public.affiliate_introductions(lower(trim(contact_email))) where status not in ('lost','duplicate');
create unique index affiliate_intro_active_company_unique on public.affiliate_introductions(lower(trim(supplier_company))) where status not in ('lost','duplicate');
create function public.guard_affiliate_no_self_claim() returns trigger language plpgsql security definer set search_path='' as $$ declare a public.affiliate_profiles%rowtype;begin
 select * into a from public.affiliate_profiles where id=new.affiliate_id;
 if new.status not in ('lost','duplicate') and (lower(trim(new.contact_email))=lower(trim(a.email)) or (nullif(trim(a.company),'') is not null and lower(trim(new.supplier_company))=lower(trim(a.company)))) then raise exception 'Self-referrals are not eligible';end if;
 return new;
end $$;
revoke all on function public.guard_affiliate_no_self_claim() from public,anon,authenticated;
create trigger zz_affiliate_no_self_claim before insert or update on public.affiliate_introductions for each row execute function public.guard_affiliate_no_self_claim();
-- New and edited partner rates are flat 20%; untouched historical profile rates
-- aren't silently rewritten. All new commission events nevertheless use 20%.
create function public.guard_flat_affiliate_rate() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='INSERT' then
   if new.commission_rate is distinct from 20::numeric then raise exception 'Flat 20%% affiliate rate required';end if;
 elsif new.commission_rate is distinct from old.commission_rate and new.commission_rate is distinct from 20::numeric then raise exception 'Flat 20%% affiliate rate required';end if;
 return new;
end $$;
revoke all on function public.guard_flat_affiliate_rate() from public,anon,authenticated;
create trigger zz_flat_affiliate_rate before insert or update on public.affiliate_profiles for each row execute function public.guard_flat_affiliate_rate();
-- Refund review currently flags the entire receipt as disputed. Partial refunds,
-- clawbacks and monthly >=£50 batch settlement require a reconciled ledger before
-- payout can be supported. Fail closed rather than mark individual rows paid.
create function public.guard_review_commission_ledger() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='INSERT' then
   if new.status<>'pending' or new.commission_rate is distinct from 20::numeric or new.commission_amount is distinct from round(new.subscription_value*0.20,2) or nullif(trim(new.supplier_payment_reference),'') is null or new.supplier_paid_at is null or new.paid_at is not null or new.payment_reference is not null then raise exception 'Verified received payment at flat 20%% required';end if;
 elsif (new.status='paid' and old.status<>'paid') or new.paid_at is distinct from old.paid_at or new.payment_reference is distinct from old.payment_reference then
   raise exception 'Payout blocked until monthly minimum and refund reconciliation are implemented and approved';
 end if;
 return new;
end $$;
revoke all on function public.guard_review_commission_ledger() from public,anon,authenticated;
create trigger zz_review_commission_ledger before insert or update on public.affiliate_commissions for each row execute function public.guard_review_commission_ledger();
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
 values(a.id,i.id,to_char(p_paid_at at time zone 'UTC','YYYY-MM-DD'),i.subscription_type,round(p_net,2),20,round(round(p_net,2)*0.20,2),(p_paid_at at time zone 'UTC')::date+30,trim(p_reference),p_paid_at)
 returning id into v_id;
 update public.affiliate_introductions set first_payment_at=coalesce(first_payment_at,p_paid_at) where id=i.id;
 return v_id;
end $$;
commit;
