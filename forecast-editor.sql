-- MetLabs Forecast Desk: issuance versions, region tags, date ranges and private drafts.
-- Run once in the SQL Editor of the existing MetLabs Supabase project.
-- Safe to run again. Does not delete or replace existing discussions or editor accounts.
begin;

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

commit;
notify pgrst, 'reload schema';
