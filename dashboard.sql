-- Install after operations-center.sql and weekly-scheduling.sql.
begin;
create table if not exists public.metlabs_desk (
 id uuid primary key default gen_random_uuid(),
 kind text not null,
 person uuid not null,
 body jsonb not null default '{}',
 created_at timestamptz not null default now()
);
create unique index if not exists desk_one_clock on public.metlabs_desk(person) where kind='clock' and not (body ? 'end');
create unique index if not exists desk_level on public.metlabs_desk(kind) where kind='level';
create unique index if not exists desk_availability on public.metlabs_desk(person) where kind='availability';
create unique index if not exists desk_pin on public.metlabs_desk((body->>'ref')) where kind='pin';
create unique index if not exists desk_request on public.metlabs_desk((body->>'ref')) where kind='request' and not (body ? 'resolved');
alter table public.metlabs_desk enable row level security;
revoke all on public.metlabs_desk from anon,public,authenticated;
grant select on public.metlabs_desk to authenticated;
drop policy if exists desk_read on public.metlabs_desk;
create policy desk_read on public.metlabs_desk for select to authenticated using(
 public.metlabs_is_employee() and (person=auth.uid() or public.metlabs_ops_role() in ('lead','admin')
 or (kind='clock' and not (body ? 'end')) or kind in ('level','pin','product','report','alert')));
create or replace function public.metlabs_desk_action(op text, payload jsonb default '{}')
returns void language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 manager boolean:=coalesce(public.metlabs_ops_role() in ('lead','admin'),false);
 ref uuid:=nullif(payload->>'ref','')::uuid;
 title text:=btrim(payload->>'title');
 assignee uuid:=nullif(payload->>'assignee','')::uuid;
 details jsonb;
begin
 if me is null or public.metlabs_is_employee() is not true then raise exception 'Employee access required'; end if;
 if jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>5000 then raise exception 'Invalid input'; end if;
 if op in ('opening','fill','withdraw','product','level','pin','unpin','resolve','assign','remove') and not manager then raise exception 'Manager access required'; end if;
 if op in ('opening','product','report','alert','availability','request') and coalesce(length(title),0) not between 1 and 600 then raise exception 'Include details'; end if;
 if assignee is not null and not exists(select from public.metlabs_forecast_editors where user_id=assignee) then raise exception 'Unknown employee'; end if;
 case op
 when 'in' then insert into public.metlabs_desk(kind,person) values('clock',me);
 when 'out' then
  update public.metlabs_desk set body=jsonb_build_object('end',now()) where person=me and kind='clock' and not (body ? 'end');
  if not found then raise exception 'No open clock'; end if;
 when 'level' then
  if coalesce((payload->>'level')::integer,0) not between 1 and 5 then raise exception 'Invalid level'; end if;
  insert into public.metlabs_desk(kind,person,body) values('level',me,jsonb_build_object('level',(payload->>'level')::integer))
  on conflict(kind) where kind='level' do update set body=excluded.body,person=me,created_at=now();
 when 'availability' then
  insert into public.metlabs_desk(kind,person,body) values(op,me,jsonb_build_object('title',title))
  on conflict(person) where kind='availability' do update set body=excluded.body,created_at=now();
 when 'request' then
  select content into details from public.metlabs_ops_records where kind='shift' and id=ref and content->>'employee_id'=me::text and (content->>'end')::timestamptz>now();
  if not found or coalesce(payload->>'type','') not in ('Coverage','Swap') then raise exception 'Select a current or future shift of yours'; end if;
  insert into public.metlabs_desk(kind,person,body) values(op,me,jsonb_build_object('ref',ref,'type',payload->>'type','title',title,'start',details->>'start','end',details->>'end'));
 when 'resolve','cancel' then
  update public.metlabs_desk set body=body||jsonb_build_object('resolved',now()) where kind='request' and id=ref and (manager or person=me) and not (body ? 'resolved');
  if not found then raise exception 'Request unavailable'; end if;
 when 'opening' then
  if length(title)>180 or not coalesce(isfinite((payload->>'start')::timestamptz) and isfinite((payload->>'end')::timestamptz)
    and (payload->>'end')::timestamptz>greatest(now(),(payload->>'start')::timestamptz),false)
    or payload->>'start' is null or coalesce(length(btrim(payload->>'region')),0) not between 1 and 180 then raise exception 'Check region and shift times'; end if;
  insert into public.metlabs_desk(kind,person,body) values(op,me,jsonb_build_object('title',title,'region',payload->>'region','start',(payload->>'start')::timestamptz,'end',(payload->>'end')::timestamptz));
 when 'withdraw' then delete from public.metlabs_desk where kind='opening' and id=ref;
 when 'fill' then
  delete from public.metlabs_desk where kind='opening' and id=ref returning body into details;
  if not found or assignee is null or (details->>'end')::timestamptz<=now() then raise exception 'Opening unavailable'; end if;
  insert into public.metlabs_ops_records(kind,title,content) values('shift',details->>'title',(details-'title')||jsonb_build_object('employee_id',assignee,'assignment',details->>'title'));
 when 'product' then
  if not coalesce(isfinite((payload->>'due')::timestamptz),false) then raise exception 'Due date required'; end if;
  insert into public.metlabs_desk(kind,person,body) values(op,me,jsonb_build_object('title',title,'due',(payload->>'due')::timestamptz,'assignee',assignee,'stage',case when assignee is null then 'Unclaimed' else 'In progress' end));
 when 'claim','assign' then
  if op='claim' then assignee:=me; end if;
  update public.metlabs_desk set body=body||jsonb_build_object('assignee',assignee,'stage',case when assignee is null then 'Unclaimed' else 'In progress' end)
  where kind='product' and id=ref and (op='assign' or body->>'assignee' is null);
  if not found then raise exception 'Assignment changed. Refresh and retry.'; end if;
 when 'stage' then
  if coalesce(payload->>'stage','') not in ('In progress','Awaiting review','Complete') then raise exception 'Invalid stage'; end if;
  update public.metlabs_desk set body=body||jsonb_build_object('stage',payload->>'stage') where kind='product' and id=ref and body->>'assignee' is not null and (manager or body->>'assignee'=me::text);
  if not found then raise exception 'Assignment unavailable'; end if;
 when 'remove' then delete from public.metlabs_desk where kind='product' and id=ref;
 when 'pin' then
  if not exists(select from public.metlabs_ops_records where id=ref and kind in ('announcement','message','handoff')) then raise exception 'Message unavailable'; end if;
  insert into public.metlabs_desk(kind,person,body) values(op,me,jsonb_build_object('ref',ref)) on conflict do nothing;
 when 'unpin' then delete from public.metlabs_desk where kind='pin' and body->>'ref'=ref::text;
 when 'report','alert' then insert into public.metlabs_desk(kind,person,body) values(op,me,jsonb_build_object('title',title));
 else raise exception 'Unknown action';
 end case;
end $$;
revoke all on function public.metlabs_desk_action(text,jsonb) from public,anon;
grant execute on function public.metlabs_desk_action(text,jsonb) to authenticated;
commit;
