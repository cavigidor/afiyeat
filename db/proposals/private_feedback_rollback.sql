-- Removes Shape Afiyeat feedback storage (CP7). Deletes every stored submission: take a backup first
-- if any should be kept.
DROP FUNCTION IF EXISTS public.feedback_for_week(DATE);
DROP FUNCTION IF EXISTS public.feedback_for_period(TIMESTAMPTZ, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.feedback_week_bounds(DATE);
DROP TABLE IF EXISTS public.feedback_submissions;
DROP FUNCTION IF EXISTS public.feedback_submissions_before_insert();
