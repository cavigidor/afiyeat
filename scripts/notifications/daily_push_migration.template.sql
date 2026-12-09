-- CP8 PROPOSAL (db/proposals/daily_notifications.sql). Generated from
-- scripts/notifications/; NOT applied to production. Carried over from draft
-- PR #25 (feat/notifications-fun-facts-explore @ e44e895) with the CP8
-- additions marked "CP8" below: an account-wide push switch
-- (notification_settings), release_device_token for sign-out without a
-- session, a stricter timezone check, a recorded scheduler time, and the
-- Explore deep link in every daily push.
--
-- Daily engagement notifications: at most three a day, at a fixed local time
-- in the user's own saved timezone (profiles.timezone, which the app saves
-- at sign-in and whenever it returns to the foreground with a new zone):
--
--   7am  good_morning_fun_fact  "Good morning!" + a fact about animals, the
--                               world, nature or space ({{FACT_COUNT}}, one per day).
--   8am  morning_explore        Explore your city ({{MORNING_COUNT}} ideas).
--   5pm  evening_explore        Evening city exploration ({{EVENING_COUNT}} ideas). Cafés and
--                               restaurants only appear as places to explore.
--
-- CONSENT (App Review Guideline 4.5.4): these are engagement/promotional
-- pushes, so they go ONLY to users who explicitly opted in to that push in
-- Profile > Notifications, where the consent wording is shown. One row in
-- notification_consents per push the user agreed to. No row = no push.
-- Existing accounts start with no rows, so nobody receives any of these
-- until they opt in themselves; allowing notifications in the iOS dialog is
-- not consent to these.
--
-- Eligible for push p on a given day = has a registered device token
--   AND has a saved, valid timezone AND has a consent row for p.
-- The app removes a device's token when iOS notification permission is off,
-- and on sign-out; a token belongs to one account at a time
-- (claim_device_token moves it to whoever signs in on that phone).
--
-- Duplicates: each send is claimed in daily_push_sent (one row per user per
-- push, holding the local date of the last send) with an atomic upsert
-- BEFORE notify_user() is called. Overlapping or repeated cron runs,
-- several devices, or travel across the date line can't produce a second
-- push for the same local date. notify_user() fans out to every device the
-- user is signed in on; each device gets it once.
--
-- Rotation: by days since 2026-01-01 in the user's local date, so the 60
-- facts never repeat within 60 days, including across 31 Dec / 1 Jan, and
-- the 8am and 5pm lists are ordered so the same kind of activity is never
-- suggested twice on one day.
--
-- Scheduler: retires every older scheduled ENGAGEMENT push, so the three
-- above are the only ones:
--   - good-morning-treat    (8am treat)                   send_good_morning_treat()
--   - daily-prompt          (11pm UTC food prompt)        send_daily_prompt()
--   - weekly-suggestions    (Mon 15:00 UTC)               send_weekly_suggestions()
--   - weekly-digest         (Mon 16:00 UTC)               send_weekly_digest()
--   - inactivity-reminders  (daily 17:00 UTC)             send_inactivity_reminders()
-- Their functions are left in place (unscheduled) for rollback.
-- NOT touched: social/transactional pushes, which are triggers, not cron
-- (notify_on_follow_insert, notify_on_follow_accepted,
-- notify_on_shared_list_item_insert, notify_on_friend_visited_your_to_go_place),
-- notify_user(), device_tokens, the send-push Edge Function, and the
-- purge-expired-place-cache maintenance job.
--
-- Rollback: see the end of this file.

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table if not exists public.daily_push_sent (
  user_id uuid not null references auth.users(id) on delete cascade,
  push_kind text not null,
  last_sent_date date not null,
  primary key (user_id, push_kind)
);

-- CP8: when the scheduler handed this push to notify_user (its scheduled
-- send). Actual arrival is up to APNs and iOS and is not recorded here.
alter table public.daily_push_sent add column if not exists claimed_at timestamptz not null default now();

-- CP8: Supabase's default privileges give anon and authenticated ALL on new
-- tables in public, so the grants below only mean something after this.
revoke all on public.daily_push_sent from anon, authenticated, public;
grant all on public.daily_push_sent to service_role;
alter table public.daily_push_sent enable row level security;
-- No policies: only the SECURITY DEFINER senders below touch it.

-- Explicit opt-in, one row per push the user agreed to. consent_version
-- records which wording they saw (see src/lib/notificationPreferences.ts).
create table if not exists public.notification_consents (
  user_id uuid not null references auth.users(id) on delete cascade,
  push_kind text not null
    check (push_kind in ('good_morning_fun_fact', 'morning_explore', 'evening_explore')),
  consent_version text not null check (char_length(consent_version) between 1 and 40),
  consented_at timestamptz not null default now(),
  primary key (user_id, push_kind)
);

-- Users may only supply which push and which wording; consented_at is
-- always the server's clock, so a consent time can't be backdated.
revoke all on public.notification_consents from anon, authenticated, public;
grant select, delete on public.notification_consents to authenticated;
grant insert (user_id, push_kind, consent_version) on public.notification_consents to authenticated;
grant all on public.notification_consents to service_role;
alter table public.notification_consents enable row level security;

drop policy if exists "Users can view own notification consents" on public.notification_consents;
create policy "Users can view own notification consents"
  on public.notification_consents for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can give own notification consent" on public.notification_consents;
create policy "Users can give own notification consent"
  on public.notification_consents for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can withdraw own notification consent" on public.notification_consents;
create policy "Users can withdraw own notification consent"
  on public.notification_consents for delete to authenticated
  using (user_id = auth.uid());

-- CP8: the account-wide push switch (Profile > Notifications > Push
-- notifications). No row = on, so social pushes keep working for existing
-- accounts exactly as today. Off = nothing at all is pushed to this account
-- (social, daily or manual): send-push and the daily sender both check it.
-- Separate from the daily consents above, which stay off until opted in.
create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

revoke all on public.notification_settings from anon, authenticated, public;
grant select on public.notification_settings to authenticated;
-- update includes user_id only because PostgREST upserts set every sent
-- column; the policy's check keeps it the caller's own id.
grant insert (user_id, push_enabled), update (user_id, push_enabled) on public.notification_settings to authenticated;
grant all on public.notification_settings to service_role;
alter table public.notification_settings enable row level security;

drop policy if exists "Users can view own notification settings" on public.notification_settings;
create policy "Users can view own notification settings"
  on public.notification_settings for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can create own notification settings" on public.notification_settings;
create policy "Users can create own notification settings"
  on public.notification_settings for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can change own notification settings" on public.notification_settings;
create policy "Users can change own notification settings"
  on public.notification_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.notification_settings_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.notification_settings_touch() from anon, authenticated, public;

drop trigger if exists notification_settings_touch on public.notification_settings;
create trigger notification_settings_touch
  before insert or update on public.notification_settings
  for each row execute function public.notification_settings_touch();

-- CP8/CP9: lets a phone give up its own registration without a session
-- (for example signing out while offline, then releasing it on the next
-- launch). It removes the row only while it still belongs to the account
-- that was signed out (p_user_id): if the phone has since been claimed by
-- another account - or by the same account signing in again, which the app
-- does only after the release - a late release can't remove that newer
-- registration. Security: the caller must know both the APNs token (held
-- only by that phone and this database; nobody can read another account's
-- tokens) and the account it belongs to; the worst it can do is stop
-- pushes to that one phone for that one account. Returns whether it did.
create or replace function public.release_device_token(p_token text, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  removed int;
begin
  if p_token is null or p_user_id is null or char_length(p_token) < 32 or char_length(p_token) > 512 then
    return false;
  end if;
  delete from public.device_tokens where token = p_token and user_id = p_user_id;
  get diagnostics removed = row_count;
  return removed > 0;
end $$;

drop function if exists public.release_device_token(text);
revoke execute on function public.release_device_token(text, uuid) from public;
grant execute on function public.release_device_token(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Shared sender
-- ---------------------------------------------------------------------

-- Sends push p_kind to every eligible user (see header) whose local time at
-- p_now is within hour p_hour, at most once per user per local date.
-- Returns the number of users sent to. p_now exists so the behaviour can
-- be tested at any moment; the cron jobs always use now().
create or replace function public.send_local_time_push(
  p_kind text,
  p_hour int,
  p_titles text[],
  p_bodies text[],
  p_now timestamptz default now()
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  local_now timestamp;
  local_date date;
  claimed boolean;
  n int;
  msg_idx int;
  sent int := 0;
begin
  n := coalesce(array_length(p_titles, 1), 0);
  if n = 0 or n <> coalesce(array_length(p_bodies, 1), 0) then
    raise exception 'send_local_time_push(%): titles and bodies must be non-empty and the same length', p_kind;
  end if;

  for r in
    select distinct dt.user_id, p.timezone as tz
    from public.device_tokens dt
    join public.profiles p on p.user_id = dt.user_id
    join public.notification_consents c on c.user_id = dt.user_id and c.push_kind = p_kind
    where p.timezone is not null
      -- CP8: the account-wide switch; no row means on.
      and not exists (
        select 1 from public.notification_settings ns
        where ns.user_id = dt.user_id and ns.push_enabled = false
      )
      -- CP8: only real IANA zone names (a typo'd or abbreviation-style zone
      -- like 'CST' or '+05' would otherwise be read as a fixed offset).
      and exists (select 1 from pg_timezone_names z where z.name = p.timezone and (z.name like '%/%' or z.name = 'UTC'))
  loop
    -- A timezone that isn't a real IANA name is skipped for that user
    -- rather than aborting the whole run.
    begin
      local_now := p_now at time zone r.tz;
    exception when others then
      continue;
    end;

    if extract(hour from local_now)::int <> p_hour then
      continue;
    end if;
    local_date := local_now::date;

    begin
      -- Claim today's send first. The upsert only succeeds if this user
      -- hasn't had this push for this local date (or a later one, e.g.
      -- after flying west across the date line); a concurrent run blocks on
      -- the row and then finds it already claimed.
      claimed := null;
      insert into public.daily_push_sent as s (user_id, push_kind, last_sent_date)
      values (r.user_id, p_kind, local_date)
      on conflict (user_id, push_kind) do update
        set last_sent_date = excluded.last_sent_date, claimed_at = now()
        where s.last_sent_date < excluded.last_sent_date
      returning true into claimed;

      if claimed is null then
        continue;
      end if;

      -- Days since 2026-01-01 (local), so the cycle runs straight through
      -- 31 Dec / 1 Jan instead of restarting each year.
      msg_idx := (((local_date - date '2026-01-01') % n) + n) % n + 1;

      perform public.notify_user(
        r.user_id,
        p_titles[msg_idx],
        p_bodies[msg_idx],
        -- CP8: tapping opens Explore (the old Home screen is gone).
        -- 'collapse_id' lets APNs/iOS replace rather than stack a repeat of
        -- the same push for the same local day (send-push sends it as
        -- apns-collapse-id), and send-push gives daily pushes a short expiry
        -- so a phone that was offline doesn't get the 7am fact at night.
        jsonb_build_object('type', p_kind, 'route', '/explore',
                           'collapse_id', p_kind || ':' || local_date::text)
      );
      sent := sent + 1;
    exception when others then
      -- Undo this user's claim so the next run (15 minutes later, same
      -- hour) retries them, and carry on with everyone else.
      raise warning 'send_local_time_push(%): user % failed: %', p_kind, r.user_id, sqlerrm;
    end;
  end loop;

  return sent;
end;
$$;

revoke execute on function public.send_local_time_push(text, int, text[], text[], timestamptz)
  from anon, authenticated, public;

-- ---------------------------------------------------------------------
-- CP10: a targeted test of one daily push for ONE named account.
-- Used for the controlled iPhone test instead of running a sender
-- (send_morning_explore etc. reach every eligible account whose local hour
-- matches - never use them as a test). This sends a single, clearly
-- labelled test message of p_kind to p_user_id only, through the same path
-- and the same checks (consent for that kind, the account-wide switch, a
-- registered device); send-push re-checks consent. It doesn't record a
-- daily send, so the account's real push for the day is unaffected.
-- CP15: it sends only when the account has EXACTLY ONE registered device
-- (the authorized test phone), so it can't reach a second phone.
-- Returns what happened: 'sent', 'no_consent', 'push_off', 'no_device',
-- 'multiple_devices' or 'unknown_kind'. Database owner / service role only.
-- ---------------------------------------------------------------------
create or replace function public.send_daily_push_test(p_user_id uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null then
    raise exception 'send_daily_push_test: an account id is required';
  end if;
  if p_kind not in ('good_morning_fun_fact', 'morning_explore', 'evening_explore') then
    return 'unknown_kind';
  end if;
  if not exists (select 1 from public.notification_consents c
                 where c.user_id = p_user_id and c.push_kind = p_kind) then
    return 'no_consent';
  end if;
  if exists (select 1 from public.notification_settings ns
             where ns.user_id = p_user_id and ns.push_enabled = false) then
    return 'push_off';
  end if;
  if not exists (select 1 from public.device_tokens dt where dt.user_id = p_user_id) then
    return 'no_device';
  end if;
  if (select count(*) from public.device_tokens dt where dt.user_id = p_user_id) <> 1 then
    return 'multiple_devices';
  end if;
  perform public.notify_user(
    p_user_id,
    'Afiyeat test',
    'Test of the ' || replace(p_kind, '_', ' ') || ' notification.',
    jsonb_build_object('type', p_kind, 'route', '/explore', 'collapse_id', p_kind || ':test')
  );
  return 'sent';
end;
$$;

revoke execute on function public.send_daily_push_test(uuid, text) from anon, authenticated, public;

-- ---------------------------------------------------------------------
-- 7am: Good morning + fun fact
-- ---------------------------------------------------------------------

create or replace function public.send_good_morning_fun_fact(p_now timestamptz default now())
returns int
language sql
security definer
set search_path = public
as $$
  select public.send_local_time_push(
    'good_morning_fun_fact',
    7,
    {{FACT_TITLES}},
    {{FACT_BODIES}},
    p_now
  );
$$;

revoke execute on function public.send_good_morning_fun_fact(timestamptz) from anon, authenticated, public;

-- ---------------------------------------------------------------------
-- 8am: Explore your city
-- ---------------------------------------------------------------------

create or replace function public.send_morning_explore(p_now timestamptz default now())
returns int
language sql
security definer
set search_path = public
as $$
  select public.send_local_time_push(
    'morning_explore',
    8,
    {{MORNING_TITLES}},
    {{MORNING_BODIES}},
    p_now
  );
$$;

revoke execute on function public.send_morning_explore(timestamptz) from anon, authenticated, public;

-- ---------------------------------------------------------------------
-- 5pm: Evening city exploration
-- ---------------------------------------------------------------------

create or replace function public.send_evening_explore(p_now timestamptz default now())
returns int
language sql
security definer
set search_path = public
as $$
  select public.send_local_time_push(
    'evening_explore',
    17,
    {{EVENING_TITLES}},
    {{EVENING_BODIES}},
    p_now
  );
$$;

revoke execute on function public.send_evening_explore(timestamptz) from anon, authenticated, public;

-- ---------------------------------------------------------------------
-- Scheduler
-- ---------------------------------------------------------------------
-- Every 15 minutes, so every timezone (including +5:30, +5:45 and +12:45
-- offsets) gets four chances inside its 7am, 8am and 5pm hour; the claim
-- above makes the extra runs no-ops.

select cron.unschedule(jobname)
from cron.job
where jobname in (
  'good-morning-treat', 'daily-prompt', 'weekly-suggestions', 'weekly-digest', 'inactivity-reminders',
  'good-morning-fun-fact', 'morning-explore', 'evening-explore'
);

select cron.schedule('good-morning-fun-fact', '*/15 * * * *', $$ select public.send_good_morning_fun_fact(); $$);
select cron.schedule('morning-explore',       '*/15 * * * *', $$ select public.send_morning_explore(); $$);
select cron.schedule('evening-explore',       '*/15 * * * *', $$ select public.send_evening_explore(); $$);

-- ---------------------------------------------------------------------
-- Rollback (run manually only if needed; not part of this migration)
-- ---------------------------------------------------------------------
-- 1. Stop the new pushes (safe, immediate):
--   select cron.unschedule(jobname) from cron.job
--    where jobname in ('good-morning-fun-fact', 'morning-explore', 'evening-explore');
--
-- 2. Only if the old pushes should come back. LIMITATION: the old functions
--    send to EVERY user with a device and ignore notification_consents, so
--    this brings back engagement pushes without in-app consent.
--   select cron.schedule('good-morning-treat',   '*/15 * * * *', $$ select public.send_good_morning_treat(); $$);
--   select cron.schedule('daily-prompt',         '0 23 * * *',   $$ select public.send_daily_prompt(); $$);
--   select cron.schedule('weekly-suggestions',   '0 15 * * 1',   $$ select public.send_weekly_suggestions(); $$);
--   select cron.schedule('weekly-digest',        '0 16 * * 1',   $$ select public.send_weekly_digest(); $$);
--   select cron.schedule('inactivity-reminders', '0 17 * * *',   $$ select public.send_inactivity_reminders(); $$);
--
-- 3. The new tables and functions can stay (nothing else uses them). If
--    they must go: drop the three wrappers, send_daily_push_test, send_local_time_push,
--    daily_push_sent and notification_consents, which deletes users'
--    recorded consents; the app's Notifications card then hides itself.
