> **Employee portal update:** For this version, follow [EMPLOYEE-PORTAL-SETUP.md](EMPLOYEE-PORTAL-SETUP.md) and run employee-portal.sql, not the older migration sequence below.

# MetLabs Forecast Desk — Supabase setup

The rest of your site remains public. Every existing Forecast navigation link and
the new home-page Forecast desk link go to forecast.html, which displays a sign-in
form until the session is verified. A signed-in reader may view discussion posts.
Only an approved editor can publish. No browser signup or password is stored in
the website files; passwords are handled by Supabase Auth.

## 1. Open (or create) your Supabase project

Go to https://supabase.com/dashboard and open the existing MetLabs project, if
you already have one; you do not need to start over. Copy the **Project URL**
and the **publishable key** from Connect or Project Settings > API Keys. The
legacy anon/public key also works. The Project URL typically resembles
`https://abcdefghijk.supabase.co`.

Edit the two placeholder values in `supabase-config.js`, for example:

```js
window.METLABS_SUPABASE = Object.freeze({
  url: "https://YOUR_ACTUAL_PROJECT_REF.supabase.co",
  publishableKey: "YOUR_ACTUAL_PUBLISHABLE_KEY"
});
```

Never use an `sb_secret_` key, the legacy service_role key, your database
password, or your account password in client-side source code. A browser
publishable key is public by design; access must be enforced by database policies.

## 2. Install the forecast tables and access policies

In the same project's SQL Editor, create a new query. Copy and paste the whole
contents of `supabase-forecast.sql`, then click Run. It creates two namespaced
tables, enables Row Level Security, and sets the required grants and policies.
A success result with no rows returned is expected.

Existing unrelated tables are not touched. An earlier version of your site may
have used different table names; data from those tables is not automatically
migrated. This uploaded site had no static discussions to migrate.

## 3. Set up login accounts

1. In Authentication > Sign In / Providers, make sure Email/password sign-in
   is enabled. Keep email confirmation enabled for regular email signup.
2. In Authentication > Users, check whether your own login account exists.
   If it doesn't, create a user with your email and a unique strong password
   using the Dashboard's Add user flow. Use a confirmed email for sign-in.
   If a public signup is not intended, disable Allow new users to sign up
   in Auth settings and keep Allow anonymous sign-ins disabled. This makes
   the site invite/admin-managed rather than publicly self-registering.
3. Copy your account's User UID (UUID) from Authentication > Users. In the SQL
   Editor run the following, replacing the example UUID with your actual UID:

```sql
insert into public.metlabs_forecast_editors (user_id)
values ('00000000-0000-0000-0000-000000000000')
on conflict (user_id) do nothing;
```

Only project administrators should run this query. Repeat it for any trusted
forecaster you want to grant publishing access. New accounts can read but
cannot publish unless authorized. Remove a user's row from the editor table to
revoke posting access (the database enforces this immediately; their browser
may need to reload to update the displayed editor form).

If using invitation emails or external recovery flows, configure the Supabase
Auth Site URL to your deployed website and its allowed redirects as needed.
This build uses normal email/password sign-in; it does not include an in-site
signup or password-reset flow. Manage accounts in the dashboard.

## 4. Upload to GitHub Pages

Extract the website ZIP. Upload/replace the files from its root in the root of
the published GitHub Pages repository, alongside `index.html`. Keep your
existing assets and publishing branch. At minimum replace `index.html` and
`forecast.html`, and add `forecast-auth.js` and the configured
`supabase-config.js`. The SQL and this guide are setup files; they do not need
to be publicly hosted. The original CNAME and radar/analytics/thermodynamics
assets are unchanged. The CNAME in the uploaded archive is `metlabswx.us`.

Allow the GitHub Pages deployment to finish. Use HTTPS. You can now click
Forecast from the website or navigate directly to forecast.html and sign in.
No further GitHub commit is needed for each new discussion.

## 5. Verify access before using the desk

- Open a private/incognito window. Forecast should prompt for email/password.
  Directly loading forecast.html must also prompt and show no discussion data.
- Sign in as a reader not listed in the editor table. The discussion list
  should be available, but the Publish form should not appear.
- Sign in as the approved editor. Publish a test discussion. It should appear
  with a server-generated issue timestamp, even after reloading.
- Sign out. The discussion list and editor form should disappear.
- In Supabase, confirm that both forecast tables have RLS enabled and that
  only the listed policies/grants apply. Check Auth settings for unwanted
  signup methods. The project owner may remove test posts in Table Editor.

## Troubleshooting

- "Forecast access is not configured": fill both values in supabase-config.js.
- Sign-in error: verify the URL, publishable/anon key, user account, and email
  confirmation. Do not paste a password into source code.
- Signed in but unable to load discussions: confirm the SQL script was run in
  the same project whose URL and key are in the config.
- Signed in but no editor form: confirm the correct user UUID is in
  metlabs_forecast_editors. Reload after permission changes.
- If the CDN fails to load, reload with network access; the app fails closed.
- You can check browser console warnings for database error codes. Never
  share your access token, secret key, or password.

## References

- Supabase email/password sign-in: https://supabase.com/docs/reference/javascript/auth-signinwithpassword
- Public browser keys: https://supabase.com/docs/guides/getting-started/api-keys
- Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Auth settings: https://supabase.com/docs/guides/auth/general-configuration
