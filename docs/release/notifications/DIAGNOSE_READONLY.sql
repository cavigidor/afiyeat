-- Afiyeat push diagnosis (read-only). One SELECT; changes nothing; shows no token, secret, email or
-- message content. "owner" = the account(s) holding the admin role (the app owner's own account).
with owner as (
  select ur.user_id, row_number() over (order by ur.user_id) as n
  from public.user_roles ur where ur.role::text = 'admin'
), o as (
  select ow.n, ow.user_id,
    (select p.timezone from public.profiles p where p.user_id = ow.user_id) as tz
  from owner ow
)
select 'owner ' || o.n || ': timezone' as check_name,
       coalesce(o.tz, '(not saved)') || case when o.tz is null then '' when exists (select 1 from pg_timezone_names z where z.name = o.tz) then ' (valid IANA)' else ' (NOT a valid IANA name)' end as value
from o
union all
select 'owner ' || o.n || ': registered devices',
       count(dt.*)::text || coalesce(' | platforms ' || string_agg(distinct dt.platform, ','), '')
       || coalesce(' | newest registration ' || to_char(max(dt.updated_at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"'), '')
       || coalesce(' | oldest ' || to_char(min(dt.created_at) at time zone 'UTC', 'YYYY-MM-DD "UTC"'), '')
from o left join public.device_tokens dt on dt.user_id = o.user_id group by o.n
union all
select 'owner ' || o.n || ': account push switch',
       coalesce((select case when ns.push_enabled then 'on' else 'OFF' end || ' (set ' || to_char(ns.updated_at at time zone 'UTC', 'YYYY-MM-DD') || ')'
                 from public.notification_settings ns where ns.user_id = o.user_id), 'no row (default on)')
from o
union all
select 'owner ' || o.n || ': daily consents',
       coalesce((select string_agg(nc.push_kind || ' v' || nc.consent_version, ', ' order by nc.push_kind)
                 from public.notification_consents nc where nc.user_id = o.user_id), 'none')
from o
union all
select 'owner ' || o.n || ': daily sends recorded',
       coalesce((select string_agg(s.push_kind || ' ' || s.last_sent_date, ', ') from public.daily_push_sent s where s.user_id = o.user_id), 'none')
from o
union all
select 'all accounts: devices', count(*)::text || ' tokens, ' || count(distinct user_id) || ' accounts, '
       || count(*) filter (where updated_at > now() - interval '30 days') || ' registered in last 30 days'
from public.device_tokens
union all
select 'all accounts: daily consents', count(*)::text || ' rows, ' || count(distinct user_id) || ' accounts' from public.notification_consents
union all
select 'all accounts: valid timezone saved', count(*)::text from public.profiles p where p.timezone is not null and exists (select 1 from pg_timezone_names z where z.name = p.timezone)
union all
select 'db secret internal_push_secret present', (exists (select 1 from private.secrets where name = 'internal_push_secret'))::text
union all
select 'cron jobs', coalesce((select string_agg(jobname || ' ' || schedule || case when active then '' else ' (inactive)' end, '; ' order by jobname) from cron.job), 'none')
union all
select 'social push triggers', coalesce((select string_agg(t.tgname || case when t.tgenabled = 'D' then ' (DISABLED)' else '' end, ', ' order by t.tgname)
       from pg_trigger t where not t.tgisinternal and t.tgname like 'notify_on_%'), 'none')
union all
select 'daily sender functions', coalesce((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('send_local_time_push','send_good_morning_fun_fact','send_morning_explore','send_evening_explore','send_daily_push_test','notify_user','claim_device_token','release_device_token')), 'none')
union all
select 'pg_net responses last 7 days (all callers)', coalesce((select string_agg(coalesce(status_code::text, 'no status') || ' x' || c, ', ' order by status_code)
       from (select status_code, count(*) c from net._http_response where created > now() - interval '7 days' group by status_code) r), 'none kept')
union all
select 'pg_net newest response', coalesce((select to_char(max(created) at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"') from net._http_response), 'none kept');
