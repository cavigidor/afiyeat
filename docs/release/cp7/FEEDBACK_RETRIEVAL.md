# Shape Afiyeat - storage, access and the weekly report (CP7)

## What is stored
`public.feedback_submissions` (proposal: `db/proposals/private_feedback.sql`, **not applied to production**):
id, submitter_id (the signed-in account, set by the server), category (`feature` / `list_type` / `bug`),
message (3-2000 characters after trimming), app_version (e.g. `1.0.0+12`, or `web+<commit>`), platform
(`ios` / `android` / `web`), client_request_id (duplicate-tap guard), created_at (set by the server).
No location, contacts, list contents or device identifiers.

## Who can do what
| Who | Send | Read own | Read others | Change / delete |
|---|---|---|---|---|
| Signed out | No | - | No | No |
| Signed-in person | Yes, as themselves only | No | No | No (removed with their account) |
| Moderator | As above | No | No | No |
| Admin (`user_roles.role = 'admin'`) | As above | Through the report functions only, anonymised | Same | No |

Enforced in the database: column-level `INSERT` grant only (no `SELECT`/`UPDATE`/`DELETE` for any API role),
RLS insert check `submitter_id = auth.uid()`, a `SECURITY DEFINER` trigger that stamps who/when, trims,
refuses duplicates and rate-limits (10 an hour, 30 a day per account), and admin functions that check
`has_role('admin')` first. Admin is a row in `public.user_roles`, which has no client write policies -
it is never derived from user-editable metadata. No service-role key is used by the app or the report.

## Granting an admin (owner, once, in the Supabase SQL editor)
```sql
INSERT INTO public.user_roles (user_id, role) VALUES ('<owner account uuid>', 'admin');
```

## Running the weekly report (owner's computer)
```
export AFIYEAT_SUPABASE_URL=...                 # the app's public URL
export AFIYEAT_SUPABASE_PUBLISHABLE_KEY=...     # the app's publishable (anon) key - never the service key
export AFIYEAT_ADMIN_EMAIL=...                  # the admin account
npx tsx scripts/feedback/weekly-report.ts                     # last full Mon-Sun week, America/Chicago
npx tsx scripts/feedback/weekly-report.ts --week 2026-12-02   # the week containing that day
npx tsx scripts/feedback/weekly-report.ts --out week.md
```
The password is asked for without echo (or read from `AFIYEAT_ADMIN_PASSWORD`). The script refuses a
service-role/secret key. It signs in, calls `feedback_for_week`, signs out, and writes Markdown.

`npx tsx scripts/feedback/weekly-report.ts --sample` prints the synthetic sample
([sample-weekly-feedback-report.md](sample-weekly-feedback-report.md)).

## How the report groups requests
No AI service. A fixed list of themes with keywords (new list types such as Video Games or Board Games,
existing list types, and features such as Dark mode or Shared lists) groups requests; anything that
matches none is grouped only with identical wording. Feature ideas count toward a list type only when
they ask for a list ("track video games"). Ranking is by distinct people - one person counts once per
theme. Bugs are ranked separately, each filed under its most serious group; crashes, sign-in, lost data
and privacy problems are listed as urgent. Examples have emails, links, phone numbers and @handles
removed. With fewer than five themes the report lists only what exists and says so.

Not configured: any recurring automation.
