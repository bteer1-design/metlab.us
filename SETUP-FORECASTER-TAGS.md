> **Employee portal update:** For this version, follow [EMPLOYEE-PORTAL-SETUP.md](EMPLOYEE-PORTAL-SETUP.md) and run employee-portal.sql, not the older migration sequence below.

# MET LABS | Forecaster tags update

This patch is based on the latest saved Models v1 Forecast page and Public Forecast Desk JavaScript. It retains the existing Models/Winter Weather navigation and current site colors. It only replaces the two Forecast Desk files—no changes are needed to the other MET LABS pages or the configured Supabase key.

## 1. Add staff profiles in Supabase

Go to your existing Supabase project and open **SQL Editor → New query**.
This patch assumes you already installed the original `supabase-forecast.sql` and the later `supabase-public-forecast.sql` migration (public discussions and editing). If the latter has not been applied, run it from your existing update first.

Paste the entire `supabase-forecaster-tags.sql` file and click **Run**.
“Success. No rows returned” is expected. Next use `ASSIGN-FORECASTERS.sql`:
- Run the initial SELECT to list approved staff accounts.
- Copy the commented UPDATE example into a separate query and remove its comment prefixes.
- Replace the example UUID with the correct staff member's user_id.
- Set their public display name, one position and up to six specialties. Use their consented public name.
- Repeat for each approved staff member.

Example (replace the UUID and titles as appropriate):

```sql
update public.metlabs_forecast_editors
set display_name = 'Blake Teer',
    forecast_position = 'Director of Forecasting',
    specialties = array['Severe Weather', 'Synoptic Meteorology']
where user_id = '00000000-0000-0000-0000-000000000000'
returning display_name, forecast_position, specialties;
```

This does not grant or revoke editor privileges. You can also edit these existing rows using Supabase Table Editor, if preferred. Titles are distinct from account permissions. New approved staff still need to be added to the editor allowlist as before.

## 2. Apply the website patch

From this zip, replace **forecast.html** and **forecast-auth.js** in your GitHub Pages repository's main website folder. Do not modify your `supabase-config.js`, header files, existing other pages or assets. Do not deploy the SQL or setup files to your public website. Commit the two files and wait for GitHub Pages to redeploy.

## 3. Use and verify

1. Sign in as a configured forecaster. The account and draft publishing preview display their assigned position and specialties.
2. Publish a genuine discussion or a clearly labeled test in your staging environment. The database stamps the staff member's public name, position and specialties automatically.
3. Edit an existing discussion as another approved editor: the original public byline is preserved.
4. Use an incognito window to verify the discussion displays the staff attribution. Ensure email addresses and auth UUIDs aren't in the response/requested public columns.
5. Sign in as a regular non-editor: they should remain unable to post or edit.
6. Update a forecaster's profile and sign out/in to refresh it. New publications take the new profile; previous publications retain their original byline.
7. Older untagged discussions still display MET LABS Forecast Desk. After confirming the author and historical role, optionally use the commented backfill query in `ASSIGN-FORECASTERS.sql` to copy profiles to matching older posts. This optional backfill changes the edited timestamp. Existing authored data is not overwritten.

A missing public profile will not prevent a trusted editor from publishing; unassigned names display MET LABS Forecast Desk. No personal emails or passwords are used as public author labels.

## Changes

- One administrator-assigned position and optional specialty badges.
- Shared public forecaster attribution with each discussion.
- Signed-in staff preview and account tags.
- Original attribution remains intact on edits.
- Existing row-level permissions remain intact.
- No changes to the rest of the website or existing Supabase settings.

The patch assumes the previously supplied Supabase schema and grants are present. The live project has not been modified or tested; check its policies after applying the migration.
