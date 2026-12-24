-- Run AFTER employee-portal.sql in the existing MetLabs Supabase project.
-- Existing data and public forecast reading are preserved. Employee roles
-- default to Forecaster; bootstrap the first administrator separately.
begin;

create table if not exists public.metlabs_ops_roles (
  user_id uuid primary key references public.metlabs_forecast_editors(user_id) on delete cascade,
  role text not null check (role in ('forecaster','lead','admin'))
);
alter table public.metlabs_ops_roles enable row level security;
revoke all on public.metlabs_ops_roles from public, anon, authenticated;

create or replace function public.metlabs_ops_role()
returns text language sql stable security definer set search_path = '' as $$
  select case when public.metlabs_is_employee() then
    coalesce((select r.role from public.metlabs_ops_roles r where r.user_id=auth.uid()),'forecaster')
    else null end;
$$;
revoke all on function public.metlabs_ops_role() from public,anon;
grant execute on function public.metlabs_ops_role() to authenticated;

create or replace function public.metlabs_ops_directory()
returns table(user_id uuid, display_name text, forecast_position text, specialties text[], role text)
language sql stable security definer set search_path = '' as $$
 select e.user_id,e.display_name,e.forecast_position,e.specialties,coalesce(r.role,'forecaster')
 from public.metlabs_forecast_editors e left join public.metlabs_ops_roles r on r.user_id=e.user_id
 where public.metlabs_is_employee() order by e.display_name nulls last,e.user_id;
$$;
revoke all on function public.metlabs_ops_directory() from public,anon;
grant execute on function public.metlabs_ops_directory() to authenticated;

-- Only an existing operations admin may authorize or revoke employees.
-- Auth account creation still takes place in the Supabase Auth dashboard.
create or replace function public.metlabs_ops_manage_staff(
 p_user_id uuid,p_name text,p_position text,p_specialties text[],p_role text,p_action text
) returns void language plpgsql security definer set search_path='' as $$
begin
 if public.metlabs_ops_role() is distinct from 'admin' then raise exception 'Administrator required' using errcode='42501'; end if;
 if p_user_id is null then raise exception 'User UID required'; end if;
 if p_action='revoke' then
  if p_user_id=auth.uid() then raise exception 'Cannot revoke your own administrator access'; end if;
  delete from public.metlabs_forecast_editors where user_id=p_user_id;
  return;
 end if;
 if p_action is distinct from 'save' or p_role is null or p_role not in ('forecaster','lead','admin')
   or char_length(btrim(coalesce(p_name,''))) not between 1 and 100
   or char_length(btrim(coalesce(p_position,''))) not between 1 and 80 then raise exception 'Invalid employee details'; end if;
 if p_user_id=auth.uid() and p_role<>'admin' then raise exception 'Cannot demote your own administrator access'; end if;
 insert into public.metlabs_forecast_editors(user_id,display_name,forecast_position,specialties)
 values(p_user_id,btrim(p_name),btrim(p_position),coalesce(p_specialties,'{}'::text[]))
 on conflict(user_id) do update set display_name=excluded.display_name,forecast_position=excluded.forecast_position,specialties=excluded.specialties;
 insert into public.metlabs_ops_roles(user_id,role) values(p_user_id,p_role)
 on conflict(user_id) do update set role=excluded.role;
end;
$$;
revoke all on function public.metlabs_ops_manage_staff(uuid,text,text,text[],text,text) from public,anon;
grant execute on function public.metlabs_ops_manage_staff(uuid,text,text,text[],text,text) to authenticated;

-- Shared authenticated work records. Titles and content are authored by staff,
-- not trusted HTML. Owner UUID, author label and timestamps are database stamped.
create table if not exists public.metlabs_ops_records (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('client','threshold','briefing','incident','timeline','message','handoff','announcement','shift','verification','graphic')),
 title text not null check(char_length(btrim(title)) between 1 and 180),
 content jsonb not null check(jsonb_typeof(content)='object' and octet_length(content::text)<=100000),
 owner_id uuid default auth.uid() references auth.users(id) on delete set null,
 owner_name text not null default 'MetLabs employee',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists metlabs_ops_kind_time_idx on public.metlabs_ops_records(kind,updated_at desc);
alter table public.metlabs_ops_records enable row level security;
revoke all on public.metlabs_ops_records from public,anon,authenticated;
grant select on public.metlabs_ops_records to authenticated;
grant insert(kind,title,content) on public.metlabs_ops_records to authenticated;
grant update(title,content) on public.metlabs_ops_records to authenticated;
grant delete on public.metlabs_ops_records to authenticated;

create or replace function public.metlabs_ops_stamp()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- System FK updates (such as deletion of an old Auth account) should
 -- preserve the historical record without re-running approval transitions.
 if tg_op='UPDATE' and new.title is not distinct from old.title and new.content is not distinct from old.content then return new; end if;
 if tg_op='INSERT' then
  new.owner_id:=auth.uid();
  select coalesce(nullif(e.display_name,''),'MetLabs employee') into new.owner_name from public.metlabs_forecast_editors e where e.user_id=auth.uid();
  new.owner_name:=coalesce(new.owner_name,'MetLabs employee');
 end if;
 -- Briefing approval is a separate privileged transition. Employees may
 -- revise a briefing only as a draft; any changed text needs a new approval.
 if new.kind='briefing' then
  if tg_op='INSERT' or coalesce(new.content->>'approval','draft')<>'approved' then
    new.content:=(new.content-'approved_by'-'approved_at')||jsonb_build_object('approval','draft');
  else
    if coalesce(public.metlabs_ops_role(),'') not in ('lead','admin')
      or coalesce(old.content->>'approval','draft')='approved'
      or new.title is distinct from old.title
      or (new.content-'approval'-'approved_by'-'approved_at') is distinct from (old.content-'approval'-'approved_by'-'approved_at')
    then raise exception 'Only a lead or administrator may approve an unchanged draft'; end if;
    new.content:=(new.content-'approved_by'-'approved_at')||jsonb_build_object('approval','approved','approved_by',auth.uid(),'approved_at',now());
  end if;
 end if;
 if new.kind in ('threshold','briefing') and not exists(
   select 1 from public.metlabs_ops_records r where r.kind='client' and r.id::text=(new.content->>'client_id')
 ) then raise exception 'Select an existing client'; end if;
 if new.kind='timeline' and not exists(
   select 1 from public.metlabs_ops_records r where r.kind='incident' and r.id::text=(new.content->>'incident_id')
 ) then raise exception 'Select an existing incident'; end if;
 if new.kind='threshold' and (jsonb_typeof(new.content->'threshold') is distinct from 'number'
   or coalesce(new.content->>'operator','') not in ('At or above','At or below')
   or (new.content->>'value' is not null and new.content->>'value'<>'' and jsonb_typeof(new.content->'value') is distinct from 'number'))
 then raise exception 'Invalid numeric decision threshold'; end if;
 if new.kind='shift' and (nullif(new.content->>'employee_id','') is null
   or nullif(new.content->>'start','') is null or nullif(new.content->>'end','') is null
   or (new.content->>'end')::timestamptz <= (new.content->>'start')::timestamptz
   or not exists(select 1 from public.metlabs_forecast_editors e where e.user_id=(new.content->>'employee_id')::uuid))
 then raise exception 'A shift requires an existing employee and valid start/end times'; end if;
 if new.kind='verification' and (jsonb_typeof(new.content->'forecast') is distinct from 'number' or jsonb_typeof(new.content->'observed') is distinct from 'number')
 then raise exception 'Verification requires numeric forecast and observed values'; end if;
 new.updated_at:=pg_catalog.clock_timestamp();
 return new;
end;
$$;
revoke all on function public.metlabs_ops_stamp() from public,anon,authenticated;
drop trigger if exists metlabs_ops_stamp_record on public.metlabs_ops_records;
create trigger metlabs_ops_stamp_record before insert or update on public.metlabs_ops_records for each row execute function public.metlabs_ops_stamp();

drop policy if exists metlabs_ops_read on public.metlabs_ops_records;
create policy metlabs_ops_read on public.metlabs_ops_records for select to authenticated using(public.metlabs_is_employee());
drop policy if exists metlabs_ops_insert on public.metlabs_ops_records;
create policy metlabs_ops_insert on public.metlabs_ops_records for insert to authenticated
 with check(public.metlabs_is_employee() and owner_id=auth.uid() and
   (kind not in ('shift','announcement') or public.metlabs_ops_role() in ('lead','admin')));
drop policy if exists metlabs_ops_update on public.metlabs_ops_records;
create policy metlabs_ops_update on public.metlabs_ops_records for update to authenticated
 using(public.metlabs_is_employee() and kind not in ('message','timeline') and
  ((kind not in ('shift','announcement') and owner_id=auth.uid()) or public.metlabs_ops_role() in ('lead','admin')))
 with check(public.metlabs_is_employee() and kind not in ('message','timeline') and
  ((kind not in ('shift','announcement') and owner_id=auth.uid()) or public.metlabs_ops_role() in ('lead','admin')));
drop policy if exists metlabs_ops_delete on public.metlabs_ops_records;
create policy metlabs_ops_delete on public.metlabs_ops_records for delete to authenticated
 using(public.metlabs_is_employee() and kind not in ('message','timeline','incident','client','briefing') and
  ((kind not in ('shift','announcement') and owner_id=auth.uid()) or public.metlabs_ops_role() in ('lead','admin')));

-- Forecast approval queue. An employee may view their own submissions;
-- lead/admin staff may see all. Only a different lead/admin can publish.
create table if not exists public.metlabs_forecast_reviews (
 id uuid primary key default gen_random_uuid(),
 submitter_id uuid references auth.users(id) on delete set null,
 submitter_name text not null,
 discussion_id uuid references public.metlabs_forecast_discussions(id) on delete set null,
 is_edit boolean not null default false,
 base_updated_at timestamptz,
 draft_id uuid,
 draft_updated_at timestamptz,
 content jsonb not null check(jsonb_typeof(content)='object' and octet_length(content::text)<=100000),
 status text not null default 'pending' check(status in ('pending','approved','returned','withdrawn')),
 submitted_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewer_id uuid references auth.users(id) on delete set null,
 reviewer_name text,
 feedback text,
 published_id uuid references public.metlabs_forecast_discussions(id) on delete set null
);
create unique index if not exists metlabs_review_pending_edit on public.metlabs_forecast_reviews(discussion_id) where status='pending' and discussion_id is not null;
create unique index if not exists metlabs_review_pending_draft on public.metlabs_forecast_reviews(draft_id) where status='pending' and draft_id is not null;
create index if not exists metlabs_reviews_status_time on public.metlabs_forecast_reviews(status,submitted_at desc);
alter table public.metlabs_forecast_reviews enable row level security;
revoke all on public.metlabs_forecast_reviews from public,anon,authenticated;
grant select on public.metlabs_forecast_reviews to authenticated;
drop policy if exists metlabs_review_read on public.metlabs_forecast_reviews;
create policy metlabs_review_read on public.metlabs_forecast_reviews for select to authenticated using(public.metlabs_is_employee() and (submitter_id=auth.uid() or public.metlabs_ops_role() in ('lead','admin')));

-- Disable all former browser paths for publishing. Security-definer approval
-- runs as the SQL owner, after explicitly checking identity, role and queue state.
revoke insert,update,delete on public.metlabs_forecast_discussions from public,anon,authenticated;
revoke insert(title,region,valid_period,confidence,synopsis,body,issuance_version,region_tags,valid_start,valid_end),
 update(title,region,valid_period,confidence,synopsis,body,issuance_version,region_tags,valid_start,valid_end)
 on public.metlabs_forecast_discussions from public,anon,authenticated;
drop policy if exists metlabs_ops_review_only_insert on public.metlabs_forecast_discussions;
create policy metlabs_ops_review_only_insert on public.metlabs_forecast_discussions as restrictive for insert to authenticated with check(false);
drop policy if exists metlabs_ops_review_only_update on public.metlabs_forecast_discussions;
create policy metlabs_ops_review_only_update on public.metlabs_forecast_discussions as restrictive for update to authenticated using(false) with check(false);
revoke all on function public.metlabs_publish_forecast(jsonb,uuid,uuid,timestamptz) from public,anon,authenticated;

-- Validate every submitted content object, including dates and tags, before
-- accepting it. The published table constraints provide a second check.
create or replace function public.metlabs_ops_validate_post(p jsonb,p_edit boolean)
returns text[] language plpgsql immutable set search_path='' as $$
declare tags text[]; s date; e date;
begin
 if jsonb_typeof(p) is distinct from 'object'
 or char_length(btrim(coalesce(p->>'title',''))) not between 1 and 160
 or char_length(btrim(coalesce(p->>'valid_period',''))) not between 1 and 160
 or char_length(btrim(coalesce(p->>'synopsis',''))) not between 1 and 600
 or char_length(btrim(coalesce(p->>'body',''))) not between 1 and 20000
 or coalesce(p->>'confidence','') not in ('Low','Moderate','High','Mixed','Not specified')
 or coalesce(p->>'issuance_version','') !~ '^[0-9]{1,4}\.[0-9]{1,4}$'
 or jsonb_typeof(p->'region_tags') is distinct from 'array' then raise exception 'Complete all forecast fields'; end if;
 select array_agg(btrim(x) order by ord) into tags from jsonb_array_elements_text(p->'region_tags') with ordinality as t(x,ord);
 if tags is null or cardinality(tags) not between 1 and 10 or exists(select 1 from unnest(tags) t(x) where x is null or char_length(x) not between 1 and 80)
 or (select count(distinct lower(x)) from unnest(tags) t(x))<>cardinality(tags) then raise exception 'Invalid or duplicate regions'; end if;
 s:=(p->>'valid_start')::date;e:=(p->>'valid_end')::date;
 if (s is null)<>(e is null) or (not p_edit and s is null) or (s is not null and e<s) then raise exception 'Invalid valid period'; end if;
 return tags;
end;
$$;
revoke all on function public.metlabs_ops_validate_post(jsonb,boolean) from public,anon,authenticated;

create or replace function public.metlabs_submit_forecast_review(p_post jsonb,p_discussion_id uuid default null,
 p_draft_id uuid default null,p_draft_updated_at timestamptz default null,p_base_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare rid uuid; author text; last_edit timestamptz;
begin
 if not public.metlabs_is_employee() then raise exception 'Employee required' using errcode='42501'; end if;
 perform public.metlabs_ops_validate_post(p_post,p_discussion_id is not null);
 select display_name into author from public.metlabs_forecast_editors where user_id=auth.uid();
 if coalesce(btrim(author),'')='' then raise exception 'Staff display name required'; end if;
 if p_discussion_id is not null then
  select updated_at into last_edit from public.metlabs_forecast_discussions where id=p_discussion_id;
  if not found or last_edit is distinct from p_base_updated_at then raise exception 'Published discussion changed; reload and retry'; end if;
 end if;
 if p_draft_id is not null and not exists(select 1 from public.metlabs_forecast_drafts d where d.id=p_draft_id and d.owner_id=auth.uid() and d.updated_at=p_draft_updated_at and d.discussion_id is not distinct from p_discussion_id) then raise exception 'Draft changed; reload and retry'; end if;
 insert into public.metlabs_forecast_reviews(submitter_id,submitter_name,discussion_id,is_edit,base_updated_at,draft_id,draft_updated_at,content)
 values(auth.uid(),author,p_discussion_id,p_discussion_id is not null,p_base_updated_at,p_draft_id,p_draft_updated_at,p_post) returning id into rid;
 return rid;
end;
$$;
revoke all on function public.metlabs_submit_forecast_review(jsonb,uuid,uuid,timestamptz,timestamptz) from public,anon;
grant execute on function public.metlabs_submit_forecast_review(jsonb,uuid,uuid,timestamptz,timestamptz) to authenticated;

create or replace function public.metlabs_resolve_forecast_review(p_review_id uuid,p_decision text,p_feedback text default '')
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.metlabs_forecast_reviews%rowtype; tags text[]; reviewer text; new_id uuid; current_edit timestamptz;
begin
 if not public.metlabs_is_employee() then raise exception 'Employee required' using errcode='42501'; end if;
 select * into r from public.metlabs_forecast_reviews where id=p_review_id for update;
 if not found or r.status<>'pending' then raise exception 'Review no longer pending'; end if;
 if char_length(coalesce(p_feedback,''))>3000 then raise exception 'Feedback too long'; end if;
 if p_decision='withdrawn' then
  if r.submitter_id is distinct from auth.uid() then raise exception 'Only submitter can withdraw' using errcode='42501'; end if;
 elsif p_decision in ('approved','returned') then
 if coalesce(public.metlabs_ops_role(),'') not in ('lead','admin')
or (r.submitter_id=auth.uid()
and public.metlabs_ops_role() <> 'admin') then raise exception 'A different lead or administrator must review' using errcode='42501'; end if;
  if p_decision='returned' and char_length(btrim(coalesce(p_feedback,'')))=0 then raise exception 'Return feedback required'; end if;
 else raise exception 'Invalid review decision'; end if;
 select coalesce(display_name,'MetLabs employee') into reviewer from public.metlabs_forecast_editors where user_id=auth.uid();
 if p_decision='approved' then
  if r.submitter_id is null or not exists(select 1 from public.metlabs_forecast_editors e where e.user_id=r.submitter_id and nullif(btrim(e.display_name),'') is not null and nullif(btrim(e.forecast_position),'') is not null) then raise exception 'Submitter needs active employee profile'; end if;
  tags:=public.metlabs_ops_validate_post(r.content,r.is_edit);
  if r.is_edit then
   if r.discussion_id is null then raise exception 'Original discussion no longer exists'; end if;
   select updated_at into current_edit from public.metlabs_forecast_discussions where id=r.discussion_id for update;
   if not found or current_edit is distinct from r.base_updated_at then raise exception 'Published discussion changed; return this review for revision'; end if;
   update public.metlabs_forecast_discussions set title=r.content->>'title',region=tags[1],valid_period=r.content->>'valid_period',confidence=r.content->>'confidence',synopsis=r.content->>'synopsis',body=r.content->>'body',issuance_version=r.content->>'issuance_version',region_tags=tags,valid_start=(r.content->>'valid_start')::date,valid_end=(r.content->>'valid_end')::date where id=r.discussion_id returning id into new_id;
  else
   insert into public.metlabs_forecast_discussions(author_id,title,region,valid_period,confidence,synopsis,body,issuance_version,region_tags,valid_start,valid_end)
   values(r.submitter_id,r.content->>'title',tags[1],r.content->>'valid_period',r.content->>'confidence',r.content->>'synopsis',r.content->>'body',r.content->>'issuance_version',tags,(r.content->>'valid_start')::date,(r.content->>'valid_end')::date) returning id into new_id;
  end if;
  -- Only remove the unchanged draft, preserving any subsequent edits.
  delete from public.metlabs_forecast_drafts where id=r.draft_id and owner_id=r.submitter_id and updated_at=r.draft_updated_at;
 end if;
 update public.metlabs_forecast_reviews set status=p_decision,reviewed_at=now(),reviewer_id=auth.uid(),reviewer_name=reviewer,feedback=left(coalesce(p_feedback,''),3000),published_id=new_id where id=r.id;
 return r.id;
end;
$$;
revoke all on function public.metlabs_resolve_forecast_review(uuid,text,text) from public,anon;
grant execute on function public.metlabs_resolve_forecast_review(uuid,text,text) to authenticated;

commit;
notify pgrst,'reload schema';
