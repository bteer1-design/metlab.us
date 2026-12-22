-- MET LABS | Forecaster name, position and specialty tags
-- Run in the existing Supabase project's SQL Editor AFTER supabase-public-forecast.sql.
-- Keeps all existing users, editor permissions and discussions.
begin;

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

commit;
notify pgrst, 'reload schema';
