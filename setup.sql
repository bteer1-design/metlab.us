create table public.discussions (
 id uuid primary key default gen_random_uuid(),
 title text not null, region text not null, valid text not null,
 confidence text not null, synopsis text not null, body text not null,
 forecaster text not null, issued_at timestamptz not null default now()
);
alter table public.discussions enable row level security;
create policy "Public read" on public.discussions for select to anon, authenticated using (true);
create policy "Admin insert" on public.discussions for insert to authenticated with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy "Admin update" on public.discussions for update to authenticated using ((auth.jwt()->'app_metadata'->>'role') = 'admin') with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy "Admin delete" on public.discussions for delete to authenticated using ((auth.jwt()->'app_metadata'->>'role') = 'admin');
grant select on public.discussions to anon, authenticated;
grant insert, update, delete on public.discussions to authenticated;
-- After creating your user in Authentication > Users, run separately:
-- update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb where email = 'YOUR_EMAIL';
