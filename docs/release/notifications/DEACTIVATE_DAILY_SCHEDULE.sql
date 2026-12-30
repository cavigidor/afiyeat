-- Rollback for ACTIVATE_DAILY_SCHEDULE.sql: stops the three daily pushes at once. Changes no data
-- (consents, devices and daily_push_sent stay). Never re-schedules a legacy job.
select cron.unschedule(jobname) from cron.job
 where jobname in ('good-morning-fun-fact', 'morning-explore', 'evening-explore');
select jobname, schedule, active from cron.job order by jobname;
