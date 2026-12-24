-- METLABS EMPLOYEE PORTAL | Run in the existing Supabase project SQL Editor.
-- Installs missing forecast functionality, preserves existing discussions and staff.
-- Uses the existing metlabs_forecast_editors allowlist for employee access.
begin;


create table if not exists public.metlabs_forecast_editors (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.metlabs_forecast_discussions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  region text not null check (char_length(btrim(region)) between 1 and 80),
  valid_period text not null check (char_length(btrim(valid_period)) between 1 and 160),
  confidence text not null check (confidence in ('Low', 'Moderate', 'High', 'Mixed', 'Not specified')),
  synopsis text not null check (char_length(btrim(synopsis)) between 1 and 600),
  body text not null check (char_length(btrim(body)) between 1 and 20000)
);

create index if not exists metlabs_forecast_created_idx
  on public.metlabs_forecast_discussions (created_at desc);

alter table public.metlabs_forecast_editors enable row level security;
alter table public.metlabs_forecast_discussions enable row level security;

-- Do not rely on browser visibility for access control.
revoke all on table public.metlabs_forecast_editors from public, anon, authenticated;
revoke all on table public.metlabs_forecast_discussions from public, anon, authenticated;
grant select on table public.metlabs_forecast_editors to authenticated;
grant select on table public.metlabs_forecast_discussions to authenticated;
-- Readers cannot edit existing posts, change permissions, or impersonate authors.
-- Only these fields are accepted from the browser; IDs and timestamps are server defaults.
grant insert (title, region, valid_period, confidence, synopsis, body)
  on table public.metlabs_forecast_discussions to authenticated;

drop policy if exists metlabs_editor_self_read on public.metlabs_forecast_editors;
create policy metlabs_editor_self_read on public.metlabs_forecast_editors
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
  );

drop policy if exists metlabs_discussion_auth_read on public.metlabs_forecast_discussions;
create policy metlabs_discussion_auth_read on public.metlabs_forecast_discussions
  for select to authenticated
  using (
    (select auth.uid()) is not null
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
  );

drop policy if exists metlabs_discussion_editor_insert on public.metlabs_forecast_discussions;
create policy metlabs_discussion_editor_insert on public.metlabs_forecast_discussions
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
    and exists (
      select 1 from public.metlabs_forecast_editors as editor
      where editor.user_id = (select auth.uid())
    )
  );



-- Staff profiles are part of the existing editor allowlist. These are public-facing
-- labels, not permission levels. Only the DB owner/administrator can assign them.
alter table public.metlabs_forecast_editors
  add column if not exists display_name text
    check (display_name is null or char_length(btrim(display_name)) between 1 and 100),
  add column if not exists forecast_position text
    check (forecast_position is null or char_length(btrim(forecast_position)) between 1 and 80),
  add column if not exists specialties text[] not null default '{}'::text[]
    check (cardinality(specialties) <= 6
           and coalesce(array_ndims(specialties), 1) = 1
           and array_position(specialties, null) is null
           and char_length(array_to_string(specialties, ',')) <= 360);

-- A snapshot preserves who issued each discussion, even if their role is changed later.
alter table public.metlabs_forecast_discussions
  add column if not exists author_display_name text,
  add column if not exists author_position text,
  add column if not exists author_specialties text[] not null default '{}'::text[];

-- Keep existing public-read and editor-only write policies intact. Extend ONLY
-- the allowed SELECT columns. Do not expose emails, account UUIDs or staff records.
revoke all (display_name, forecast_position, specialties)
  on public.metlabs_forecast_editors from public, anon, authenticated;
grant select (display_name, forecast_position, specialties)
  on public.metlabs_forecast_editors to authenticated;

revoke all (author_display_name, author_position, author_specialties)
  on public.metlabs_forecast_discussions from public, anon, authenticated;
grant select (author_display_name, author_position, author_specialties)
  on public.metlabs_forecast_discussions to anon, authenticated;

-- An INSERT takes the server-assigned profile belonging to the authenticated
-- author. Existing RLS and column grants disallow impersonation/forged labels.
-- This is an invoker-security trigger (no elevated privileges).
create or replace function public.metlabs_forecast_stamp_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select e.display_name, e.forecast_position, e.specialties
    into new.author_display_name, new.author_position, new.author_specialties
    from public.metlabs_forecast_editors e
    where e.user_id = new.author_id;
  new.author_specialties := coalesce(new.author_specialties, '{}'::text[]);
  return new;
end;
$$;

drop trigger if exists metlabs_forecast_stamp_author on public.metlabs_forecast_discussions;
create trigger metlabs_forecast_stamp_author
  before insert on public.metlabs_forecast_discussions
  for each row execute function public.metlabs_forecast_stamp_author();
revoke all on function public.metlabs_forecast_stamp_author() from public, anon, authenticated;



alter table public.metlabs_forecast_discussions
  add column if not exists issuance_version text,
  add column if not exists region_tags text[],
  add column if not exists valid_start date,
  add column if not exists valid_end date;

-- Nullable metadata preserves existing discussions which predate this editor.
alter table public.metlabs_forecast_discussions
  drop constraint if exists metlabs_issue_format,
  add constraint metlabs_issue_format check (issuance_version is null or issuance_version ~ '^[0-9]{1,4}\.[0-9]{1,4}$'),
  drop constraint if exists metlabs_valid_dates,
  add constraint metlabs_valid_dates check (
    (valid_start is null and valid_end is null) or
    (valid_start is not null and valid_end is not null and valid_end >= valid_start)
  ),
  drop constraint if exists metlabs_region_tags_valid,
  add constraint metlabs_region_tags_valid check (
    region_tags is null or (
      array_ndims(region_tags) = 1 and cardinality(region_tags) between 1 and 10
      and array_position(region_tags, null::text) is null
      and char_length(array_to_string(region_tags, '|')) <= 809
    )
  );

-- Public access remains confined to published fields. Existing RLS policies remain intact.
grant select (issuance_version, region_tags, valid_start, valid_end)
  on public.metlabs_forecast_discussions to anon, authenticated;
grant insert (issuance_version, region_tags, valid_start, valid_end)
  on public.metlabs_forecast_discussions to authenticated;
grant update (issuance_version, region_tags, valid_start, valid_end)
  on public.metlabs_forecast_discussions to authenticated;

-- Drafts are separate from published discussions. They are never queried by public readers.
create table if not exists public.metlabs_forecast_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  discussion_id uuid references public.metlabs_forecast_discussions(id) on delete set null,
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 150000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists metlabs_drafts_owner_updated_idx
  on public.metlabs_forecast_drafts(owner_id, updated_at desc);
alter table public.metlabs_forecast_drafts enable row level security;
revoke all on public.metlabs_forecast_drafts from public, anon, authenticated;
revoke all (id, owner_id, discussion_id, content, created_at, updated_at)
  on public.metlabs_forecast_drafts from public, anon, authenticated;
grant select (id, discussion_id, content, created_at, updated_at)
  on public.metlabs_forecast_drafts to authenticated;
grant insert (discussion_id, content) on public.metlabs_forecast_drafts to authenticated;
grant update (discussion_id, content) on public.metlabs_forecast_drafts to authenticated;
grant delete on public.metlabs_forecast_drafts to authenticated;

drop policy if exists metlabs_draft_owner_select on public.metlabs_forecast_drafts;
create policy metlabs_draft_owner_select on public.metlabs_forecast_drafts
  for select to authenticated using (
    owner_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
    and exists (select 1 from public.metlabs_forecast_editors e where e.user_id = (select auth.uid()))
  );
drop policy if exists metlabs_draft_owner_insert on public.metlabs_forecast_drafts;
create policy metlabs_draft_owner_insert on public.metlabs_forecast_drafts
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
    and exists (select 1 from public.metlabs_forecast_editors e where e.user_id = (select auth.uid()))
  );
drop policy if exists metlabs_draft_owner_update on public.metlabs_forecast_drafts;
create policy metlabs_draft_owner_update on public.metlabs_forecast_drafts
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
    and exists (select 1 from public.metlabs_forecast_editors e where e.user_id = (select auth.uid()))
  )
  with check (
    owner_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
    and exists (select 1 from public.metlabs_forecast_editors e where e.user_id = (select auth.uid()))
  );
drop policy if exists metlabs_draft_owner_delete on public.metlabs_forecast_drafts;
create policy metlabs_draft_owner_delete on public.metlabs_forecast_drafts
  for delete to authenticated using (
    owner_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
    and exists (select 1 from public.metlabs_forecast_editors e where e.user_id = (select auth.uid()))
  );

create or replace function public.metlabs_draft_mark_updated()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;
drop trigger if exists metlabs_draft_mark_updated on public.metlabs_forecast_drafts;
create trigger metlabs_draft_mark_updated before update on public.metlabs_forecast_drafts
  for each row execute function public.metlabs_draft_mark_updated();
revoke all on function public.metlabs_draft_mark_updated() from public, anon, authenticated;

-- Atomic publication: the draft is removed ONLY if the discussion is successfully saved.
-- SECURITY INVOKER means all existing editor/owner RLS rules and column grants still apply.
create or replace function public.metlabs_publish_forecast(
  p_post jsonb,
  p_discussion_id uuid default null,
  p_draft_id uuid default null,
  p_draft_updated_at timestamptz default null
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_draft_discussion uuid;
  v_tags text[];
  v_rows integer;
begin
  if auth.uid() is null
    or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    or not exists (select 1 from public.metlabs_forecast_editors e where e.user_id = auth.uid())
  then raise exception 'Editor authorization required' using errcode = '42501'; end if;

  if p_draft_id is not null then
    select d.discussion_id into v_draft_discussion
      from public.metlabs_forecast_drafts d
      where d.id = p_draft_id and d.updated_at = p_draft_updated_at
      for update;
    if not found or v_draft_discussion is distinct from p_discussion_id then
      raise exception 'Draft changed or is unavailable' using errcode = 'P0001';
    end if;
  end if;

  if p_post->>'issuance_version' is null or (p_post->>'issuance_version') !~ '^[0-9]{1,4}\.[0-9]{1,4}$'
    or jsonb_typeof(p_post->'region_tags') is distinct from 'array'
  then raise exception 'Issuance version and region tags are required'; end if;

  select array_agg(btrim(t) order by n) into v_tags
    from jsonb_array_elements_text(p_post->'region_tags') with ordinality as x(t,n);
  if v_tags is null or cardinality(v_tags) not between 1 and 10
    or exists (select 1 from unnest(v_tags) as tag where tag is null or char_length(tag) not between 1 and 80)
    or (select count(distinct lower(tag)) from unnest(v_tags) as tag) <> cardinality(v_tags)
  then raise exception 'Invalid or duplicate region tags'; end if;

  if p_discussion_id is null and (p_post->>'valid_start' is null or p_post->>'valid_end' is null)
  then raise exception 'Start and end dates are required'; end if;

  if p_discussion_id is null then
    insert into public.metlabs_forecast_discussions
      (title, region, valid_period, confidence, synopsis, body, issuance_version, region_tags, valid_start, valid_end)
    values
      (p_post->>'title', v_tags[1], p_post->>'valid_period', p_post->>'confidence', p_post->>'synopsis', p_post->>'body',
       p_post->>'issuance_version', v_tags, (p_post->>'valid_start')::date, (p_post->>'valid_end')::date)
    returning id into v_id;
  else
    update public.metlabs_forecast_discussions set
      title = p_post->>'title', region = v_tags[1], valid_period = p_post->>'valid_period',
      confidence = p_post->>'confidence', synopsis = p_post->>'synopsis', body = p_post->>'body',
      issuance_version = p_post->>'issuance_version', region_tags = v_tags,
      valid_start = (p_post->>'valid_start')::date, valid_end = (p_post->>'valid_end')::date
      where id = p_discussion_id returning id into v_id;
  end if;
  if v_id is null then raise exception 'No discussion was saved'; end if;

  if p_draft_id is not null then
    delete from public.metlabs_forecast_drafts where id = p_draft_id and updated_at = p_draft_updated_at;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'Draft cleanup failed'; end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.metlabs_publish_forecast(jsonb, uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.metlabs_publish_forecast(jsonb, uuid, uuid, timestamptz)
  to authenticated;

-- Canonical public discussion fields, including edit timestamps.
alter table public.metlabs_forecast_discussions add column if not exists updated_at timestamptz;
create or replace function public.metlabs_portal_mark_updated()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := pg_catalog.clock_timestamp(); return new; end;
$$;
drop trigger if exists metlabs_portal_mark_updated on public.metlabs_forecast_discussions;
create trigger metlabs_portal_mark_updated before update on public.metlabs_forecast_discussions
for each row execute function public.metlabs_portal_mark_updated();
revoke all on function public.metlabs_portal_mark_updated() from public, anon, authenticated;

-- Only verified non-anonymous accounts on the existing editor allowlist are staff.
-- SECURITY DEFINER avoids granting anonymous visitors access to the allowlist.
create or replace function public.metlabs_is_employee()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and coalesce(auth.jwt()->>'is_anonymous', 'false') = 'false'
    and exists (select 1 from public.metlabs_forecast_editors e where e.user_id = auth.uid());
$$;
revoke all on function public.metlabs_is_employee() from public;
grant execute on function public.metlabs_is_employee() to anon, authenticated;

-- Existing policies may vary across deployed versions. Restrictive policies
-- ensure older permissive policies cannot bypass these employee checks.
revoke all on public.metlabs_forecast_editors from public, anon, authenticated;
revoke all (user_id, display_name, forecast_position, specialties)
  on public.metlabs_forecast_editors from public, anon, authenticated;
grant select (user_id, display_name, forecast_position, specialties)
  on public.metlabs_forecast_editors to authenticated;
drop policy if exists metlabs_portal_editor_self on public.metlabs_forecast_editors;
create policy metlabs_portal_editor_self on public.metlabs_forecast_editors
  as restrictive for select to authenticated
  using (user_id = auth.uid() and coalesce(auth.jwt()->>'is_anonymous','false') = 'false');

-- Published forecasts remain public; no private drafts or account UUIDs exposed.
revoke all on public.metlabs_forecast_discussions from public, anon, authenticated;
revoke all (id, author_id, created_at, updated_at, title, region, valid_period, confidence, synopsis, body,
  issuance_version, region_tags, valid_start, valid_end, author_display_name, author_position, author_specialties)
  on public.metlabs_forecast_discussions from public, anon, authenticated;
grant select (id, title, region, valid_period, confidence, synopsis, body, created_at, updated_at,
  author_display_name, author_position, author_specialties, issuance_version, region_tags, valid_start, valid_end)
  on public.metlabs_forecast_discussions to anon, authenticated;
grant insert (title, region, valid_period, confidence, synopsis, body, issuance_version, region_tags, valid_start, valid_end)
  on public.metlabs_forecast_discussions to authenticated;
grant update (title, region, valid_period, confidence, synopsis, body, issuance_version, region_tags, valid_start, valid_end)
  on public.metlabs_forecast_discussions to authenticated;
drop policy if exists metlabs_discussion_auth_read on public.metlabs_forecast_discussions;
drop policy if exists metlabs_portal_public_read on public.metlabs_forecast_discussions;
create policy metlabs_portal_public_read on public.metlabs_forecast_discussions for select to anon, authenticated using (true);
drop policy if exists metlabs_portal_insert_guard on public.metlabs_forecast_discussions;
create policy metlabs_portal_insert_guard on public.metlabs_forecast_discussions as restrictive for insert to authenticated
  with check (public.metlabs_is_employee() and author_id = auth.uid());
drop policy if exists metlabs_portal_update on public.metlabs_forecast_discussions;
create policy metlabs_portal_update on public.metlabs_forecast_discussions for update to authenticated
  using (public.metlabs_is_employee()) with check (public.metlabs_is_employee());
drop policy if exists metlabs_portal_update_guard on public.metlabs_forecast_discussions;
create policy metlabs_portal_update_guard on public.metlabs_forecast_discussions as restrictive for update to authenticated
  using (public.metlabs_is_employee()) with check (public.metlabs_is_employee());

-- Private drafts: both ownership and active employment are required even if
-- additional permissive policies already exist.
drop policy if exists metlabs_portal_draft_guard on public.metlabs_forecast_drafts;
create policy metlabs_portal_draft_guard on public.metlabs_forecast_drafts as restrictive for all to authenticated
  using (owner_id = auth.uid() and public.metlabs_is_employee())
  with check (owner_id = auth.uid() and public.metlabs_is_employee());

-- Private bucket for the Alert Studio source. Upload the separate HTML file via
-- Supabase Storage dashboard; DO NOT place it in a public GitHub Pages repo.
insert into storage.buckets (id, name, public)
  values ('metlabs-employee-tools', 'metlabs-employee-tools', false)
  on conflict (id) do update set public = false;
drop policy if exists metlabs_portal_alert_read on storage.objects;
create policy metlabs_portal_alert_read on storage.objects for select to authenticated
  using (bucket_id = 'metlabs-employee-tools' and name = 'Met-Labs-Alert-Studio.html' and public.metlabs_is_employee());
drop policy if exists metlabs_portal_alert_guard on storage.objects;
create policy metlabs_portal_alert_guard on storage.objects as restrictive for select to public
  using (bucket_id <> 'metlabs-employee-tools' or (
    name = 'Met-Labs-Alert-Studio.html' and public.metlabs_is_employee()));
-- Staff may download this tool, but only dashboard administrators may change it.
drop policy if exists metlabs_portal_tools_insert_guard on storage.objects;
create policy metlabs_portal_tools_insert_guard on storage.objects as restrictive for insert to public
  with check (bucket_id <> 'metlabs-employee-tools');
drop policy if exists metlabs_portal_tools_update_guard on storage.objects;
create policy metlabs_portal_tools_update_guard on storage.objects as restrictive for update to public
  using (bucket_id <> 'metlabs-employee-tools') with check (bucket_id <> 'metlabs-employee-tools');
drop policy if exists metlabs_portal_tools_delete_guard on storage.objects;
create policy metlabs_portal_tools_delete_guard on storage.objects as restrictive for delete to public
  using (bucket_id <> 'metlabs-employee-tools');
commit;
notify pgrst, 'reload schema';
