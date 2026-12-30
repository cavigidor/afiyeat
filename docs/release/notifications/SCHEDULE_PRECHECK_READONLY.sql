-- Daily schedule precheck (read-only). Run immediately before ACTIVATE_DAILY_SCHEDULE.sql. Every row must
-- read "ok"; anything else stops the activation. Shows no token, secret, email or message text.
begin read only;
set local statement_timeout = '30s';
with fn(name, expected_md5) as (values
  ('send_local_time_push',       'b4d8ef183d527dfb58144d5f65073741'),
  ('send_good_morning_fun_fact', '4a2d68c7488bf617ee8724c6ef8040c6'),
  ('send_morning_explore',       '77378d86d35b17ec85b4ff68c82d39ff'),
  ('send_evening_explore',       '7d3f7812bc6e8da42033742bb9f2feb9'),
  ('send_daily_push_test',       '446a2e35eebfab2879b9ecbcad1c2cd3')
)
select 'sender ' || fn.name || ' is the reviewed 6a version' as check_name,
       case when p.oid is null then 'MISSING' when md5(p.prosrc) = fn.expected_md5 then 'ok' else 'DIFFERENT (' || md5(p.prosrc) || ')' end as result
from fn left join pg_proc p on p.proname = fn.name and p.pronamespace = 'public'::regnamespace
union all
select 'no legacy engagement job scheduled',
       coalesce((select 'FOUND: ' || string_agg(jobname, ', ') from cron.job where jobname in
         ('good-morning-treat','daily-prompt','weekly-suggestions','weekly-digest','inactivity-reminders')), 'ok')
union all
select 'none of the three daily jobs exists yet',
       coalesce((select 'FOUND: ' || string_agg(jobname, ', ') from cron.job where jobname in
         ('good-morning-fun-fact','morning-explore','evening-explore')), 'ok')
union all
select 'only purge-expired-place-cache otherwise',
       coalesce((select 'OTHER JOBS: ' || string_agg(jobname, ', ') from cron.job where jobname not in
         ('purge-expired-place-cache','good-morning-fun-fact','morning-explore','evening-explore')), 'ok')
union all
select 'send-push refuses legacy types (policy deployed in 11a)', 'check in report: 11a deployed 23 Dec 01:44 UTC'
union all
select 'internal_push_secret present', case when exists (select 1 from private.secrets where name = 'internal_push_secret') then 'ok' else 'MISSING' end
union all
select 'senders not callable by app users',
       case when exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                           and p.proname in ('send_local_time_push','send_good_morning_fun_fact','send_morning_explore','send_evening_explore','send_daily_push_test')
                           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))
            then 'CALLABLE BY anon/authenticated' else 'ok' end
union all
select 'accounts that would receive (consent + device + valid timezone, push on)',
       (select count(distinct c.user_id)::text from public.notification_consents c
          join public.device_tokens dt on dt.user_id = c.user_id
          join public.profiles p on p.user_id = c.user_id
         where exists (select 1 from pg_timezone_names z where z.name = p.timezone)
           and not exists (select 1 from public.notification_settings ns where ns.user_id = c.user_id and ns.push_enabled = false))
       || ' (information)';
rollback;
