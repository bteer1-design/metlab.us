-- Run once after operations-center.sql. Existing shifts remain unchanged.
begin;
create table if not exists public.metlabs_weekly_budgets (
 week_start date primary key check(extract(isodow from week_start)=1),
 hours numeric(9,2) not null check(hours>=0 and hours<'Infinity'::numeric)
);
alter table public.metlabs_weekly_budgets enable row level security;
revoke all on public.metlabs_weekly_budgets from public,anon,authenticated;
grant select,insert,update,delete on public.metlabs_weekly_budgets to authenticated;
drop policy if exists budget_read on public.metlabs_weekly_budgets;
create policy budget_read on public.metlabs_weekly_budgets for select to authenticated using(public.metlabs_is_employee());
drop policy if exists budget_manage on public.metlabs_weekly_budgets;
create policy budget_manage on public.metlabs_weekly_budgets for all to authenticated
 using(public.metlabs_is_employee() and public.metlabs_ops_role() in ('admin','lead'))
 with check(public.metlabs_is_employee() and public.metlabs_ops_role() in ('admin','lead'));
commit;
