-- MetLabs Forecast desk: execute in the Supabase SQL Editor as the project owner.
-- Uses separate metlabs_forecast_* tables so existing projects/tables are untouched.
-- Safe to run again for this schema (no discussion data is deleted).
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

commit;

-- After creating or identifying your own user in Authentication > Users,
-- separately run the following template, replacing the example with your user UUID:
-- insert into public.metlabs_forecast_editors(user_id)
-- values ('00000000-0000-0000-0000-000000000000')
-- on conflict (user_id) do nothing;
--
-- To revoke publishing access:
-- delete from public.metlabs_forecast_editors
-- where user_id = '00000000-0000-0000-0000-000000000000';
