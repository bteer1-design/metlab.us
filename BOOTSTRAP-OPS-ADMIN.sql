-- Run the SELECT first to find your existing approved forecaster UID.
select e.user_id,u.email,e.display_name,e.forecast_position
from public.metlabs_forecast_editors e join auth.users u on u.id=e.user_id;
-- Then copy the next statement into a new SQL query, replace the placeholder
-- with YOUR actual UUID, remove comment prefixes and execute.
-- insert into public.metlabs_ops_roles(user_id,role)
-- values ('00000000-0000-0000-0000-000000000000','admin')
-- on conflict(user_id) do update set role='admin';
-- Use Staff Administration to authorize a second lead or admin. Forecasts
-- require a different reviewer; no employee can approve their own submission.
