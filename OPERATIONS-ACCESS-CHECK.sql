-- Optional read-only audit after operations-center.sql. Review in SQL Editor.
select schemaname,tablename,rowsecurity
from pg_tables
where schemaname='public' and tablename in ('metlabs_ops_roles','metlabs_ops_records','metlabs_forecast_reviews','metlabs_forecast_discussions');

select tablename,policyname,cmd,roles,permissive,qual,with_check
from pg_policies
where schemaname='public' and tablename in ('metlabs_ops_records','metlabs_forecast_reviews','metlabs_forecast_discussions')
order by tablename,policyname;

select
 has_table_privilege('anon','public.metlabs_ops_records','SELECT') as anon_ops_read_should_be_false,
 has_table_privilege('anon','public.metlabs_forecast_reviews','SELECT') as anon_review_read_should_be_false,
 has_function_privilege('anon','public.metlabs_ops_manage_staff(uuid,text,text,text[],text,text)','EXECUTE') as anon_admin_should_be_false,
 has_function_privilege('authenticated','public.metlabs_publish_forecast(jsonb,uuid,uuid,timestamptz)','EXECUTE') as legacy_publish_should_be_false,
 has_function_privilege('authenticated','public.metlabs_submit_forecast_review(jsonb,uuid,uuid,timestamptz,timestamptz)','EXECUTE') as submit_rpc_should_be_true;

-- This audit checks database configuration, not a real user's authorization.
-- Use separate test employee and lead accounts to verify actual RLS behavior.
