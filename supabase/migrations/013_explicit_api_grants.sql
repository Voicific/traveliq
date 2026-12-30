-- Explicit, least-privilege API grants for fresh Supabase projects with
-- automatic new-table access disabled. RLS remains enforced for browser roles.
begin;
grant select on public.profiles to authenticated;
grant select on public.leads to authenticated;
revoke insert,update,delete on public.leads from anon,authenticated;
grant select on public.blog_posts to anon,authenticated;
grant select on public.affiliate_applications to authenticated;
grant insert(first_name,last_name,email,phone,country,role,company,linkedin,experience,supplier_types,network_size,methods,notes,status,terms_version) on public.affiliate_applications to anon,authenticated;
grant update(status,reviewed_at) on public.affiliate_applications to authenticated;
grant select on public.affiliate_profiles,public.affiliate_introductions,public.affiliate_commissions to authenticated;
grant update(tier,commission_rate,status,company) on public.affiliate_profiles to authenticated;
grant insert(affiliate_id,supplier_company,contact_name,contact_email,supplier_type,notes) on public.affiliate_introductions to authenticated;
grant update(status,subscription_type,subscription_value,signed_at,admin_notes) on public.affiliate_introductions to authenticated;
grant update(status) on public.affiliate_commissions to authenticated;
commit;
