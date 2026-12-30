-- Afiyeat daily notifications: turn ON the agreed 7 AM / 8 AM / 5 PM local-time schedule.
-- NOT APPLIED. Needs the owner's separate approval, after SCHEDULE_PRECHECK_READONLY.sql reads all "ok"
-- and the controlled delivery test (DELIVERY_TEST_PLAN.md) has passed on the owner's iPhone.
--
-- What it does: adds exactly three pg_cron jobs, each every 15 minutes. Each run sends only to accounts that
--   (1) explicitly opted in to that push in Profile > Notifications (notification_consents),
--   (2) have a registered device, (3) have a saved, valid timezone, and whose local time is in the 7:00,
--   8:00 or 17:00 hour; an atomic per-account, per-push, per-local-day claim (daily_push_sent) makes the
--   other three runs in that hour no-ops, so nobody gets a push twice.
-- What it never does: restore any legacy job (good-morning-treat, daily-prompt, weekly-suggestions,
--   weekly-digest, inactivity-reminders). It refuses to run if any of them exists, if any of the three jobs
--   already exists, or if a sender function differs from the reviewed 6a version.
-- Rollback: DEACTIVATE_DAILY_SCHEDULE.sql (removes the three jobs; no data change).
begin;
do $$
declare
  bad text;
begin
  select string_agg(jobname, ', ') into bad from cron.job
   where jobname in ('good-morning-treat','daily-prompt','weekly-suggestions','weekly-digest','inactivity-reminders');
  if bad is not null then raise exception 'stopped: legacy engagement job(s) present: %', bad; end if;

  select string_agg(jobname, ', ') into bad from cron.job
   where jobname in ('good-morning-fun-fact','morning-explore','evening-explore');
  if bad is not null then raise exception 'stopped: daily job(s) already scheduled: %', bad; end if;

  select string_agg(f.name, ', ') into bad
    from (values ('send_local_time_push','b4d8ef183d527dfb58144d5f65073741'),
                 ('send_good_morning_fun_fact','4a2d68c7488bf617ee8724c6ef8040c6'),
                 ('send_morning_explore','77378d86d35b17ec85b4ff68c82d39ff'),
                 ('send_evening_explore','7d3f7812bc6e8da42033742bb9f2feb9')) f(name, md5sum)
    left join pg_proc p on p.proname = f.name and p.pronamespace = 'public'::regnamespace
   where p.oid is null or md5(p.prosrc) <> f.md5sum;
  if bad is not null then raise exception 'stopped: sender function(s) missing or not the reviewed version: %', bad; end if;
end $$;

select cron.schedule('good-morning-fun-fact', '*/15 * * * *', $job$ select public.send_good_morning_fun_fact(); $job$);
select cron.schedule('morning-explore',       '*/15 * * * *', $job$ select public.send_morning_explore(); $job$);
select cron.schedule('evening-explore',       '*/15 * * * *', $job$ select public.send_evening_explore(); $job$);

-- Expected: exactly evening-explore, good-morning-fun-fact, morning-explore (all */15, active) and purge-expired-place-cache.
select jobname, schedule, active from cron.job order by jobname;
commit;
