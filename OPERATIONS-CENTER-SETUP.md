# MET LABS — Weather Operations Center

This upgrade adds all ten proposed desks while retaining the public website,
the protected employee portal, existing Radar integration, and private Alert Studio.

## Upgrade an existing installation

1. Back up your database / website as appropriate. In the **same** Supabase
   project's SQL Editor, paste and execute the entire `operations-center.sql`.
   It adds operations records, roles, and forecast review queues; it does not
   delete existing accounts, discussions, drafts, or storage objects.
2. Open `BOOTSTRAP-OPS-ADMIN.sql`. Run its SELECT to find your existing
   approved employee UUID. Copy the commented INSERT into a new query,
   replace the example UID with your own, uncomment it, and Run.
   Do not make an arbitrary account an administrator.
3. Upload these six updated website files to your GitHub Pages repository root:
   `employee.html`, `employee-portal.js`, `employee-portal.css`,
   `employee-ops.js`, `employee-ops.css`, and the latest `radar.html`.
   Other site files remain compatible. Alternatively upload the contents of
   the entire `metlab.us-main` directory. Do not deploy SQL/setup files
   unless desired; they contain no new passwords. Do NOT upload the
   PRIVATE-SUPABASE-UPLOAD directory to GitHub.
4. Sign in. Open **Staff administration**. Your account should show the
   Administrator role. Assign a second trusted employee as Lead forecaster
   or Administrator if you want your own forecast submissions to be reviewed.
5. Test with separate employee, lead and public accounts before operational use.

Important: the new SQL deliberately disables the old direct-publication RPC and
authenticated discussion writes. During the short window between migration
and site deployment the old editor may not publish. Do not rerun older
forecast migrations after installing this one.

## Fresh installation

Run `employee-portal.sql` first, then `operations-center.sql`, authorize your
initial employee and set their public profile in Supabase, and bootstrap the admin
as shown above. Upload the real Alert Studio HTML to the private
`metlabs-employee-tools` bucket, and deploy the website.

## What each desk does

* **Severe weather operations** – manually refresh official NWS active alerts
  by state, view bulletin details, and create an incident from an alert.
* **Emergency management** – shared client/jurisdiction records with facilities,
  coordinates and contacts, NWS alert point lookup, entered threshold/value
  comparison, client briefing draft and lead-approved workflow. Approved
  briefings can be downloaded or opened as email drafts; no automatic sending.
  Coordinates are sent to the NWS only when the employee requests a lookup.
* **Incident operations** – named incidents with hazard, priority, region,
  source, lifecycle status and append-only timeline entries.
* **Model guidance** – NOAA official model products and legacy NAM reference,
  Open-Meteo GFS/RRFS blended 24-hour point guidance (including available CAPE,
  CIN and lifted index), and existing MetLabs model sounding. Model availability
  and units vary by provider; missing values are not replaced by fabricated data.
* **Internal communications** – employee messages by channel, lead/admin
  announcements, handoff records and refresh notifications for new messages.
  Messages are in-app records, not SMS or real-time push. The Communications
  page checks for new messages every 30 seconds while open.
* **Shift scheduling** – lead/admin creates and edits dated assignments,
  staff and regional responsibilities. Staff may view upcoming shifts.
* **Forecast approval** – submit from the existing editor. Only another lead or
  admin may approve and publish or return it with feedback. The submitter can
  withdraw or revise returned items. Existing public posts remain public;
  edits need the same approval. Original forecaster attribution is preserved.
* **Graphics studio** – branded severe, snowfall, general or EMA briefing
  graphics, optional local map/radar image, original Alert Studio link,
  PNG export and saved shared text templates. No uploaded local graphics
  are stored by this feature; geographic model contour generation is not
  included. Use county drawings from Alert Studio and existing map tools.
* **Forecast verification** – manually record matching valid time, issued
  forecast value, observed value and source; calculates signed bias,
  mean absolute error and root mean squared error by quantity/units.
* **Staff administration** – authorize an existing Auth UID, assign public
  forecaster tags and a separate authorization role, revoke employee access.
  Create Auth users and handle password recovery in Supabase, not the web portal.

## Access model

All operations records are employee-only and shared internally among approved
employees; no external client portal is included. Ordinary employees can create
operational records and edit their own editable items. Leads and admins can
edit team records, assign shifts, approve briefings and review someone else's
forecast. Only admins may authorize/revoke staff and assign roles. The first
administrator must be bootstrapped in SQL. The database refuses direct forecast
publication, self-approval, anonymous access and nonemployee operations access.

Verify the following with actual Supabase accounts:

- Public visitor: employee portal closed; no access to ops records/reviews.
- Signed-in Auth user without editor allowlist entry: same restriction.
- Forecaster: shared records and their own review queue; cannot approve their
  own or anyone else's forecasts, assign shifts or administer staff.
- Lead: sees the queue and may approve other forecasters; never their own.
- Administrator: may authorize existing Auth users and roles, but cannot
  revoke/demote themselves in this interface or approve their own forecast.
- Submit a test discussion, confirm that it does not show on the public desk,
  approve it with a different lead, and confirm it is now public.
- Return another discussion with feedback and revise it in the editor.
- Sign out or revoke the employee; operational data and embedded tools close.
- Check all radar/model/alert sources, client alert point lookup, and graphics
  exports after deployment.

## Scope and production caution

The project remains GitHub Pages + Supabase. Public data providers can be
unavailable, stale, rate-limited or have changing model products. NWS sources
are official; MetLabs briefings are editorial, not an official warning system.
This initial version does not automatically send alerts, monitor 24/7 in the
background, connect paying client accounts, or ingest GRIB model fields.
The Open-Meteo point endpoint is included for non-commercial evaluation;
obtain suitable commercial API terms or self-host/licensed data before using
it for a revenue-generating product. Never place private API keys in GitHub
client-side JavaScript. All operational records are visible to every approved
employee, so establish internal privacy procedures before entering real
client contact details.

The SQL has not been executed against your live project. Apply it in a staging
project or backed-up existing project first and validate access with real
separate accounts.
