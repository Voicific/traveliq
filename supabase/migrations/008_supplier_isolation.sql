-- Review-only migration. Apply on isolated test database first.
begin;
alter table public.suppliers add column if not exists is_demo boolean not null default false;
alter table public.profiles add column if not exists is_approved boolean not null default false;
alter table public.suppliers alter column is_demo set default false;
alter table public.profiles alter column is_approved set default false;
-- Separate private settings from directory metadata. Only owner/admin may read or write.
create table public.supplier_private_config (
 supplier_id uuid primary key references public.suppliers(id) on delete cascade,
 knowledge_base_text text, knowledge_base_url text, gemini_voice_name text,
 use_eleven_labs boolean, eleven_labs_agent_id text, hedra_avatar_id text
);
insert into public.supplier_private_config select id,knowledge_base_text,knowledge_base_url,gemini_voice_name,use_eleven_labs,eleven_labs_agent_id,hedra_avatar_id from public.suppliers;
-- Old preview links are invalidated; legacy fields are cleared after transactional backfill.
revoke all on function public.get_supplier_by_preview_token(uuid) from public,anon,authenticated;
drop function public.get_supplier_by_preview_token(uuid);
-- DROP removes the columns from API-visible schema; backfilled private data is preserved.
alter table public.suppliers drop column knowledge_base_text,drop column knowledge_base_url,drop column gemini_voice_name,drop column use_eleven_labs,drop column eleven_labs_agent_id,drop column hedra_avatar_id,drop column preview_token;
-- Revoke both table-level AND existing per-column grants. Directory is an explicit allowlist.
revoke all on public.suppliers from public,anon,authenticated;
do $$ declare c record; begin
 for c in select column_name from information_schema.columns where table_schema='public' and table_name='suppliers' loop
 execute format('revoke all (%I) on public.suppliers from public,anon,authenticated',c.column_name);
 end loop;
end $$;
grant select(id,name,type,logo_url,banner_url,video_url,short_description,long_description,avatar_image_url,website_url,is_published,is_demo,created_at,updated_at) on public.suppliers to anon,authenticated;
grant insert(owner_id,name,type,logo_url,banner_url,video_url,short_description,long_description,avatar_image_url,website_url,is_published,is_demo) on public.suppliers to authenticated;
grant update(name,type,logo_url,banner_url,video_url,short_description,long_description,avatar_image_url,website_url,is_published,is_demo) on public.suppliers to authenticated;
grant delete on public.suppliers to authenticated;
-- No user-controlled metadata decides authorization.
create function public.can_manage_supplier(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (public.is_admin() or exists(select 1 from public.suppliers s join public.profiles p on p.id=s.owner_id where s.id=p_id and p.id=auth.uid() and p.is_approved is true));
$$;
revoke all on function public.can_manage_supplier(uuid) from public,anon;
grant execute on function public.can_manage_supplier(uuid) to authenticated;
alter table public.supplier_private_config enable row level security;
revoke all on public.supplier_private_config from public,anon,authenticated;
grant select,insert,update on public.supplier_private_config to authenticated;
create policy private_cfg_read on public.supplier_private_config for select to authenticated using(public.can_manage_supplier(supplier_id));
create policy private_cfg_insert on public.supplier_private_config for insert to authenticated with check(public.can_manage_supplier(supplier_id));
create policy private_cfg_update on public.supplier_private_config for update to authenticated using(public.can_manage_supplier(supplier_id)) with check(public.can_manage_supplier(supplier_id));
-- Prevent moving an existing configuration across tenants.
create function public.guard_private_config_tenant() returns trigger language plpgsql set search_path='' as $$ begin
 if new.supplier_id<>old.supplier_id then raise exception 'Private supplier ID immutable';end if;return new;
end $$;
create trigger guard_private_config before update on public.supplier_private_config for each row execute function public.guard_private_config_tenant();
-- Public listing fields can be edited by approved owner/admin only.
do $$ declare p record;begin
 for p in select policyname from pg_policies where schemaname='public' and tablename='suppliers' loop execute format('drop policy %I on public.suppliers',p.policyname);end loop;
end $$;
create policy suppliers_public_directory on public.suppliers for select to anon,authenticated using(is_published=true);
create policy suppliers_private_directory on public.suppliers for select to authenticated using(public.can_manage_supplier(id));
create policy suppliers_admin_delete on public.suppliers for delete to authenticated using(public.is_admin());
create policy suppliers_owner_insert on public.suppliers for insert to authenticated with check(public.is_admin() or (owner_id=auth.uid() and not is_demo and not is_published and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_approved is true)));
create policy suppliers_owner_update on public.suppliers for update to authenticated using(public.can_manage_supplier(id)) with check(public.can_manage_supplier(id));
create function public.guard_supplier_role_fields() returns trigger language plpgsql set search_path='' as $$ begin
 if not public.is_admin() and (new.owner_id is distinct from old.owner_id or new.is_demo is distinct from old.is_demo or new.is_published is distinct from old.is_published) then raise exception 'Admin approval required to publish or change ownership/demo status';end if;return new;
end $$;
create trigger guard_supplier_role_fields before update on public.suppliers for each row execute function public.guard_supplier_role_fields();
-- Owner dashboard query without exposing other suppliers' owner IDs.
create function public.my_supplier_directory_entry() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',s.id,'name',s.name,'type',s.type,'logo_url',s.logo_url,'banner_url',s.banner_url,'video_url',s.video_url,'short_description',s.short_description,'long_description',s.long_description,'website_url',s.website_url,'is_published',s.is_published)
 from public.suppliers s where s.owner_id=auth.uid() and public.can_manage_supplier(s.id) order by s.created_at limit 1;
$$;
revoke all on function public.my_supplier_directory_entry() from public,anon;
grant execute on function public.my_supplier_directory_entry() to authenticated;
-- Ensure old leads policy does not rely on a caller being granted owner_id.
drop policy if exists leads_supplier_read on public.leads;
create policy leads_supplier_read on public.leads for select to authenticated using(public.can_manage_supplier(supplier_id));
-- Stop self-promotion: remove broad UPDATE, grant only harmless self-edit columns.
revoke insert,update,delete on public.profiles from public,anon,authenticated;
do $$ declare c record; begin
 for c in select column_name from information_schema.columns where table_schema='public' and table_name='profiles' loop
 execute format('revoke insert (%I),update (%I) on public.profiles from public,anon,authenticated',c.column_name,c.column_name);
 end loop;
end $$;
grant update(full_name,company_name) on public.profiles to authenticated;
create function public.set_supplier_approval(p_id uuid,p_approved boolean) returns void language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required';end if;
 update public.profiles set is_approved=p_approved where id=p_id and role='supplier';
end $$;
revoke all on function public.set_supplier_approval(uuid,boolean) from public,anon;
grant execute on function public.set_supplier_approval(uuid,boolean) to authenticated;
-- Exact approved-answer retrieval, owner/admin internal preview only; never returns source documents.
create table public.supplier_approved_answers (
 id uuid primary key default gen_random_uuid(),supplier_id uuid not null references public.suppliers(id) on delete cascade,
 question text not null check(length(question) between 1 and 500), answer text not null check(length(answer) between 1 and 3000),
 source_label text not null check(length(source_label) between 1 and 200), approved boolean not null default false,
 unique(supplier_id,question)
);
create unique index supplier_approved_answer_normalized on public.supplier_approved_answers(supplier_id,lower(trim(question)));
alter table public.supplier_approved_answers enable row level security;
revoke all on public.supplier_approved_answers from public,anon,authenticated;
grant select,insert,update,delete on public.supplier_approved_answers to authenticated;
create policy approved_answers_owner on public.supplier_approved_answers for all to authenticated using(public.can_manage_supplier(supplier_id)) with check(public.can_manage_supplier(supplier_id));
create trigger guard_approved_answer_tenant before update on public.supplier_approved_answers for each row execute function public.guard_private_config_tenant();
create function public.preview_approved_supplier_answer(p_supplier uuid,p_question text) returns jsonb language plpgsql security invoker set search_path='' as $$ declare result jsonb; begin
 if auth.uid() is null or not public.can_manage_supplier(p_supplier) then raise exception 'Supplier access required';end if;
 select jsonb_build_object('answer',answer,'source',source_label) into result from public.supplier_approved_answers where supplier_id=p_supplier and approved and lower(trim(question))=lower(trim(p_question)) limit 1;
 return coalesce(result,jsonb_build_object('handoff',true));
end $$;
revoke all on function public.preview_approved_supplier_answer(uuid,text) from public,anon;
grant execute on function public.preview_approved_supplier_answer(uuid,text) to authenticated;
commit;
