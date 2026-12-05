# MetLabs publishing setup
1. Create a Supabase project. In SQL Editor run setup.sql once.
2. In Authentication > Users create your staff account with email/password. Disable public signups in authentication settings if you want invite-only access.
3. Run the commented UPDATE at the end of setup.sql separately, replacing YOUR_EMAIL with your actual staff account email. Sign out and back in after changing roles.
4. In backend.js replace both placeholders with your project URL and publishable (or legacy anon) key. NEVER use the service role or secret key in browser code.
5. Commit the files to your existing GitHub Pages repository. Navigate to admin.html and sign in. Published posts appear on forecast.html on reload.
6. Test logged-out public reads, admin publishing/edit/delete, and denied writes from a non-admin account. The database policies, not the HTML, enforce permissions. This starter has not been tested with a live Supabase project. No drafts or image uploads are implemented.
