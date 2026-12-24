# MetLabs Employee Portal — deployment

**Radar update:** If the employee portal is already working, upload only the four updated files `employee.html`, `employee-portal.js`, `employee-portal.css`, and `radar.html`. No new SQL or storage upload is required. The Radar tab is employee-gated, but the underlying existing radar page remains public by design.

This version keeps your existing public forecast discussions, staff profiles,
private drafts, radar, winter weather, thermodynamics and analytics. Employees
are accounts already approved in `public.metlabs_forecast_editors`.

## 1. Run the new SQL

In your existing Supabase project, open SQL Editor, create a new query, paste
the entire `employee-portal.sql` file and Run. It installs missing forecast
schema, preserves the existing discussions and accounts, and creates the
private `metlabs-employee-tools` bucket and access policies. Do not rerun the
older setup scripts afterward. A success response with no rows is normal.

## 2. Install the private Alert Studio

In Supabase > Storage, open the **private** bucket `metlabs-employee-tools`.
Upload the separate `Met-Labs-Alert-Studio.html` delivered alongside this ZIP
at the bucket root, retaining that exact filename. Do NOT upload that private
HTML document to GitHub. The identically named file in the website ZIP is only
a redirect to the employee dashboard. Replace the old public file with it.

The browser downloads the real tool through authenticated Storage and opens it
in a sandboxed iframe. Staff can still export PNG and standalone editable HTML.
Like any downloaded client-side tool, a copy already obtained by an authorized
person cannot be recalled. If the original tool was previously publicly hosted,
the old published copies/Git history may still be available; remove public
copies and restrict your repository history if confidentiality is required.

## 3. Approve employees

Existing approved forecast editors automatically qualify. To add someone:
create/confirm their account in Supabase Authentication > Users, copy their UID,
then run this SQL (replace the example UUID and staff details):

```sql
insert into public.metlabs_forecast_editors
  (user_id, display_name, forecast_position, specialties)
values
  ('00000000-0000-0000-0000-000000000000',
   'Employee Name', 'Forecaster', array['Severe Weather'])
on conflict (user_id) do update
set display_name = excluded.display_name,
    forecast_position = excluded.forecast_position,
    specialties = excluded.specialties;
```

Use the existing `ASSIGN-FORECASTERS.sql` to manage staff labels. To revoke
employee access, delete the person's row from the editors table:

```sql
delete from public.metlabs_forecast_editors
where user_id = '00000000-0000-0000-0000-000000000000';
```

Database and Storage policies enforce revocation; an open portal checks
membership when refocused and every minute. Disable public signups and anonymous
sign-ins in Supabase Authentication settings if you do not use them elsewhere.

## 4. Deploy the site

Extract this ZIP and upload the **contents** of the `metlab.us-main` directory
to the root of your existing GitHub Pages site, replacing the matching files.
The Supabase public configuration and CNAME are preserved. No service role
key, password or credentials are added. Older duplicate forecast HTML pages
and the old Alert Studio URL now redirect to the appropriate public/employee
page. The SQL and setup guides do not need to be publicly hosted.

## 5. Verify before use

- Logged out: open the home page; Employee Login appears beside Get in touch.
- Direct `employee.html#alert`: only the login form appears.
- Sign in with an authenticated non-editor: portal stays locked.
- Approved employee: Dashboard, Radar, Met Labs Alert, Create forecasts, Published
  forecasts are available. Test switching into/out of Radar, loading its products and point soundings, the actual alert map, export PNG, private
  draft save/resume and public forecast publication.
- Public forecast page: read published discussions, never see editing controls.
- Sign out: dashboard closes, editor contents clear, studio and radar frames are destroyed.
- Verify employee-only storage download and draft/publish access with a normal
  account; verify the employee-tools bucket is not public.

The staff grant is deliberately the same as the existing editor grant: every
approved employee can create/edit forecasts and open Alert Studio. Distinct
employee job permissions would require a separate roles model.
