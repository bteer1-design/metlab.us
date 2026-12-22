-- MET LABS / ADMINISTRATOR ONLY
-- 1. Run just this SELECT to see approved editors and any assigned profile.
--    Results include private emails for you as the administrator; do not publish them.
select e.user_id, u.email, e.display_name, e.forecast_position, e.specialties
from public.metlabs_forecast_editors e
join auth.users u on u.id = e.user_id
order by u.email;

-- 2. Copy the following UPDATE into a new query; remove the comment prefixes,
--    replace the example UUID with the real approved editor's user_id,
--    and choose the actual public name, position and specialties.
--    This UPDATE never grants a new user publishing privileges.
--
-- update public.metlabs_forecast_editors
-- set display_name = 'Blake Teer',
--     forecast_position = 'Director of Forecasting',
--     specialties = array['Severe Weather', 'Synoptic Meteorology']
-- where user_id = '00000000-0000-0000-0000-000000000000'
-- returning display_name, forecast_position, specialties;

-- Suggested positions (choose confirmed titles):
-- Director of Forecasting | Lead Forecaster | Forecaster | Student Forecaster
-- Research & Development | Severe Weather Forecaster | Winter Weather Forecaster
--
-- Suggested specialties (0 to 6 per forecaster):
-- Severe Weather | Winter Weather | Synoptic Meteorology | Tropical Weather
-- Radar Analysis | Numerical Weather Prediction | Forecast Analytics
--
-- 3. OPTIONAL: After assigning staff profiles, you may copy the confirmed
--    current profile to older discussions with no recorded byline and a matching
--    original author ID. Run ONLY if you want the current role/name used for
--    these old posts. This does not overwrite already-stamped attribution.
--    It will update the existing edited timestamp because the post is modified.
--
-- update public.metlabs_forecast_discussions d
-- set author_display_name = e.display_name,
--     author_position = e.forecast_position,
--     author_specialties = e.specialties
-- from public.metlabs_forecast_editors e
-- where d.author_id = e.user_id
--   and d.author_display_name is null
--   and e.display_name is not null
--   and e.forecast_position is not null
-- returning d.title, d.author_display_name, d.author_position;
