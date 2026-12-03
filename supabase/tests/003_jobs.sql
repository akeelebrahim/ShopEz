-- ===========================================================
-- Tests for 003_durable_scraping_jobs.sql
-- ===========================================================
-- DISPOSABLE LOCAL DATABASE ONLY. Never run against a Supabase project.
--
-- Setup: create a disposable database, then apply in order
--   supabase/tests/stub_auth.sql
--   supabase/migrations/001_initial_schema.sql
--   (grants, see stub_auth.sql)
--   supabase/migrations/002_auth_approval.sql
--   supabase/migrations/003_durable_scraping_jobs.sql
--   this file
--
-- Expected: a run of PASS notices and ALL JOB CHECKS COMPLETED.

\set ON_ERROR_STOP 1

-- ===========================================================
-- Assertion helpers
-- ===========================================================

CREATE OR REPLACE FUNCTION pg_temp.expect_denied(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (not denied): %', label;
EXCEPTION
  WHEN insufficient_privilege THEN RAISE NOTICE 'PASS denied: %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_error(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (no error): %', label;
EXCEPTION
  WHEN insufficient_privilege THEN RAISE EXCEPTION 'FAIL (denied, expected a different error): %', label;
  WHEN others THEN RAISE NOTICE 'PASS rejected: %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_eq(q text, want text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  EXECUTE q INTO got;
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL %: got % want %', label, COALESCE(got, 'NULL'), COALESCE(want, 'NULL');
  END IF;
  RAISE NOTICE 'PASS %: %', label, COALESCE(got, 'NULL');
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_true(q text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got boolean;
BEGIN
  EXECUTE q INTO got;
  IF got IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %: expression was not true', label;
  END IF;
  RAISE NOTICE 'PASS %', label;
END $$;


-- Simulates a browser request: PostgREST sets both the subject and the role
-- claim, and the role claim is what stops a direct connection from being
-- mistaken for a privileged server session.
CREATE OR REPLACE FUNCTION pg_temp.act_as(p_sub text, p_role text DEFAULT 'authenticated')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_sub, false);
  PERFORM set_config('request.jwt.claim.role', p_role, false);
END $$;

/** Back to a direct server session: no JWT claims at all. */
CREATE OR REPLACE FUNCTION pg_temp.act_as_server() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', false);
  PERFORM set_config('request.jwt.claim.role', '', false);
END $$;

-- ===========================================================
-- Fixtures
-- ===========================================================

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-0000000000a1', 'jobadmin@test.invalid', NOW()),
 ('00000000-0000-0000-0000-0000000000a2', 'jobuser@test.invalid',  NOW()),
 ('00000000-0000-0000-0000-0000000000a3', 'jobpending@test.invalid', NOW());

UPDATE profiles SET role = 'admin', approval_status = 'approved', approved_at = NOW()
WHERE id = '00000000-0000-0000-0000-0000000000a1';
UPDATE profiles SET approval_status = 'approved' WHERE id = '00000000-0000-0000-0000-0000000000a2';
-- …a3 is left pending on purpose.

-- An unapproved account that nonetheless holds the admin role: the case the
-- 001 policies got wrong.
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000000a3';

INSERT INTO product_sources (id, name, base_url, adapter_type, is_enabled, scrape_frequency_hours)
VALUES
 ('00000000-0000-0000-0000-0000000000b1', 'Alpha Market', 'https://alpha.example.bh', 'playwright', true, 6),
 ('00000000-0000-0000-0000-0000000000b2', 'Beta Market',  'https://beta.example.bh',  'playwright', true, 6),
 ('00000000-0000-0000-0000-0000000000b3', 'Gamma (disabled)', 'https://gamma.example.bh', 'playwright', false, 6);

-- ===========================================================
-- Source bounds
-- ===========================================================

SELECT pg_temp.expect_error(
  $q$UPDATE product_sources SET max_pages = 0 WHERE id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'max_pages below the allowed range');
SELECT pg_temp.expect_error(
  $q$UPDATE product_sources SET max_concurrency = 99 WHERE id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'max_concurrency above the allowed range');
SELECT pg_temp.expect_error(
  $q$UPDATE product_sources SET request_timeout_ms = 10 WHERE id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'request timeout below the allowed range');

SELECT pg_temp.expect_eq(
  $q$SELECT schedule_timezone FROM product_sources WHERE id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'Asia/Bahrain', 'schedule timezone is explicit');

-- ===========================================================
-- next_scrape_slot: missed windows cost one run, not one each
-- ===========================================================

SELECT pg_temp.expect_true(
  $q$SELECT public.next_scrape_slot(NOW() - INTERVAL '3 days', 1) > NOW()$q$,
  'a slot three days behind advances past now');
SELECT pg_temp.expect_true(
  $q$SELECT public.next_scrape_slot(NOW() - INTERVAL '3 days', 1) < NOW() + INTERVAL '1 hour 1 minute'$q$,
  'and lands in the next window, not seventy-two runs later');
SELECT pg_temp.expect_true(
  $q$SELECT public.next_scrape_slot(NOW() + INTERVAL '2 hours', 6) = NOW() + INTERVAL '2 hours'$q$,
  'a future slot is left alone');

-- ===========================================================
-- Dispatch authorization
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a2');
SELECT pg_temp.expect_denied(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual')$q$,
  'approved non-admin requests a refresh');
RESET ROLE;
SELECT pg_temp.act_as_server();

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a3');
SELECT pg_temp.expect_denied(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual')$q$,
  'unapproved admin requests a refresh');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraping_jobs$q$,
  '0', 'unapproved admin cannot read job rows');
RESET ROLE;
SELECT pg_temp.act_as_server();

SET ROLE anon;
SELECT pg_temp.act_as('', 'anon');
SELECT pg_temp.expect_denied(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual')$q$,
  'anonymous requests a refresh');
RESET ROLE;
SELECT pg_temp.act_as_server();

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.expect_denied(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'scheduled')$q$,
  'an admin queues a *scheduled* run, which is the server''s own');
RESET ROLE;
SELECT pg_temp.act_as_server();

-- A browser must never be able to claim, finish or schedule.
SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.expect_denied($q$SELECT public.claim_scraping_job('worker-1')$q$, 'admin claims a job');
SELECT pg_temp.expect_denied($q$SELECT public.enqueue_due_scrapes()$q$, 'admin runs the scheduler');
SELECT pg_temp.expect_denied($q$SELECT public.reclaim_expired_scraping_jobs()$q$, 'admin reclaims leases');
RESET ROLE;
SELECT pg_temp.act_as_server();

-- A browser cannot forge a job row directly either: no INSERT policy exists.
SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.expect_denied(
  $q$INSERT INTO scraping_jobs (source_id, status) VALUES ('00000000-0000-0000-0000-0000000000b1', 'pending')$q$,
  'admin inserts a job row directly');
RESET ROLE;
SELECT pg_temp.act_as_server();

-- ===========================================================
-- Dispatch behaviour
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');

SELECT pg_temp.expect_error(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b3', 'manual')$q$,
  'refresh on a disabled source');
SELECT pg_temp.expect_error(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-00000000ffff', 'manual')$q$,
  'refresh on a source that does not exist');

-- The real thing.
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual') AS first_job \gset
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraping_jobs WHERE source_id = '00000000-0000-0000-0000-0000000000b1'$q$,
  '1', 'a manual refresh queues one job');
SELECT pg_temp.expect_eq(
  $q$SELECT trigger_type || '/' || status FROM scraping_jobs WHERE source_id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'manual/pending', 'queued as a pending manual run');
SELECT pg_temp.expect_eq(
  $q$SELECT requested_by::text FROM scraping_jobs WHERE source_id = '00000000-0000-0000-0000-0000000000b1'$q$,
  '00000000-0000-0000-0000-0000000000a1', 'the requester is recorded');

-- Idempotency: a double-clicked button is one job, and the same id comes back.
SELECT pg_temp.expect_eq(
  format($q$SELECT (public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual') = %L)::text$q$, :'first_job'),
  'true', 'a repeated request returns the same job');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraping_jobs WHERE source_id = '00000000-0000-0000-0000-0000000000b1'$q$,
  '1', 'and does not queue a second');

-- Idempotency covers work in flight, not a key forever. Once a job has
-- finished, the same source may be refreshed again in the same minute, and
-- the caller must never be handed the finished job's id as if it were queued.
SELECT pg_temp.expect_true(
  format($q$SELECT status IN ('pending','running') FROM scraping_jobs WHERE id = %L$q$, :'first_job'),
  'the job returned by a repeated request is actually active');

RESET ROLE;
SELECT pg_temp.act_as_server();

-- Overlap: not even the server can open a second active job for one source.
SELECT pg_temp.expect_error(
  $q$INSERT INTO scraping_jobs (source_id, status, trigger_type, idempotency_key)
     VALUES ('00000000-0000-0000-0000-0000000000b1', 'pending', 'scheduled', 'other-key')$q$,
  'a second active job for the same source');

-- ===========================================================
-- Claiming
-- ===========================================================

SELECT pg_temp.expect_eq(
  $q$SELECT (public.claim_scraping_job('worker-1')).status$q$,
  'running', 'the worker claims the due job');
SELECT pg_temp.expect_eq(
  $q$SELECT locked_by || '/' || attempts::text FROM scraping_jobs WHERE source_id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'worker-1/1', 'the lease holder and attempt count are recorded');
SELECT pg_temp.expect_true(
  $q$SELECT lease_expires_at > NOW() FROM scraping_jobs WHERE source_id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'the lease has an expiry in the future');

-- Nothing else is due, so a second worker gets nothing rather than the same job.
SELECT pg_temp.expect_eq(
  $q$SELECT COALESCE((public.claim_scraping_job('worker-2')).id::text, 'none')$q$,
  'none', 'a second worker is handed no job when none is due');

SELECT pg_temp.expect_error($q$SELECT public.claim_scraping_job('')$q$, 'a claim with no worker identity');

-- Heartbeat belongs to the lease holder.
SELECT pg_temp.expect_eq(
  format($q$SELECT public.heartbeat_scraping_job(%L, 'worker-1')::text$q$, :'first_job'),
  'true', 'the lease holder may heartbeat');
SELECT pg_temp.expect_eq(
  format($q$SELECT public.heartbeat_scraping_job(%L, 'worker-impostor')::text$q$, :'first_job'),
  'false', 'another worker may not heartbeat, and is told to stop');

-- Finishing belongs to the lease holder too.
SELECT pg_temp.expect_denied(
  format($q$SELECT public.finish_scraping_job(%L, 'worker-impostor', 'completed')$q$, :'first_job'),
  'another worker finishes the job');

SELECT pg_temp.expect_eq(
  format($q$SELECT (public.finish_scraping_job(%L, 'worker-1', 'completed', 10, 4, 6, 0)).status$q$, :'first_job'),
  'completed', 'the lease holder completes the job');
SELECT pg_temp.expect_eq(
  $q$SELECT status || '/' || COALESCE(last_sync_at::text <> '', 'f')
    FROM product_sources WHERE id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'idle/true', 'a completed run marks the source idle and records the sync time');
SELECT pg_temp.expect_true(
  $q$SELECT next_run_at > NOW() FROM product_sources WHERE id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'and schedules the next run');

-- ===========================================================
-- Retry and backoff
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b2', 'manual') AS retry_job \gset
RESET ROLE;
SELECT pg_temp.act_as_server();

SELECT public.claim_scraping_job('worker-1');
SELECT pg_temp.expect_eq(
  format($q$SELECT (public.finish_scraping_job(%L, 'worker-1', 'failed', 0, 0, 0, 0, 'network timeout')).status$q$, :'retry_job'),
  'pending', 'a failure with attempts left returns to the queue');
SELECT pg_temp.expect_true(
  format($q$SELECT due_at > NOW() AND last_error = 'network timeout' FROM scraping_jobs WHERE id = %L$q$, :'retry_job'),
  'and is delayed by a backoff with the error recorded');

-- Spend the remaining attempts.
UPDATE scraping_jobs SET due_at = NOW() WHERE id = :'retry_job';
SELECT public.claim_scraping_job('worker-1');
SELECT public.finish_scraping_job(:'retry_job', 'worker-1', 'failed', 0, 0, 0, 0, 'again');
UPDATE scraping_jobs SET due_at = NOW() WHERE id = :'retry_job';
SELECT public.claim_scraping_job('worker-1');
SELECT pg_temp.expect_eq(
  format($q$SELECT (public.finish_scraping_job(%L, 'worker-1', 'failed', 0, 0, 0, 0, 'and again')).status$q$, :'retry_job'),
  'failed', 'a failure with attempts exhausted ends as failed');
SELECT pg_temp.expect_eq(
  $q$SELECT status FROM product_sources WHERE id = '00000000-0000-0000-0000-0000000000b2'$q$,
  'error', 'and the source is marked in error');

-- ===========================================================
-- Lease expiry
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual') AS lease_job \gset
RESET ROLE;
SELECT pg_temp.act_as_server();

SELECT public.claim_scraping_job('worker-doomed');
-- Simulate the worker dying: its lease runs out with the job still 'running'.
UPDATE scraping_jobs SET lease_expires_at = NOW() - INTERVAL '1 minute' WHERE id = :'lease_job';
SELECT pg_temp.expect_eq($q$SELECT public.reclaim_expired_scraping_jobs()::text$q$, '1', 'an expired lease is reclaimed');
SELECT pg_temp.expect_eq(
  format($q$SELECT status || '/' || COALESCE(locked_by, 'none') FROM scraping_jobs WHERE id = %L$q$, :'lease_job'),
  'pending/none', 'the job returns to the queue with the lease released');

-- With attempts exhausted it is failed rather than requeued forever.
UPDATE scraping_jobs SET attempts = max_attempts WHERE id = :'lease_job';
SELECT public.claim_scraping_job('worker-doomed');
UPDATE scraping_jobs SET lease_expires_at = NOW() - INTERVAL '1 minute' WHERE id = :'lease_job';
SELECT public.reclaim_expired_scraping_jobs();
SELECT pg_temp.expect_eq(
  format($q$SELECT status FROM scraping_jobs WHERE id = %L$q$, :'lease_job'),
  'failed', 'an expired lease with no attempts left is failed, not requeued');

-- ===========================================================
-- Rechecking the source at execution time
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual') AS disabled_job \gset
RESET ROLE;
SELECT pg_temp.act_as_server();

-- Disabled AFTER queueing: the run must not start.
UPDATE product_sources SET is_enabled = false WHERE id = '00000000-0000-0000-0000-0000000000b1';
SELECT pg_temp.expect_eq(
  $q$SELECT COALESCE((public.claim_scraping_job('worker-1')).id::text, 'none')$q$,
  'none', 'a job whose source was disabled after queueing is not handed out');
SELECT pg_temp.expect_eq(
  format($q$SELECT status FROM scraping_jobs WHERE id = %L$q$, :'disabled_job'),
  'cancelled', 'it is cancelled instead');

UPDATE product_sources SET is_enabled = true WHERE id = '00000000-0000-0000-0000-0000000000b1';

-- ===========================================================
-- Cancellation
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual') AS cancel_job \gset
RESET ROLE;
SELECT pg_temp.act_as_server();

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a2');
SELECT pg_temp.expect_denied(
  format($q$SELECT public.request_scrape_cancellation(%L)$q$, :'cancel_job'),
  'a non-admin cancels a run');
RESET ROLE;
SELECT pg_temp.act_as_server();

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.expect_eq(
  format($q$SELECT public.request_scrape_cancellation(%L)::text$q$, :'cancel_job'),
  'true', 'an admin cancels a queued run');
RESET ROLE;
SELECT pg_temp.act_as_server();

SELECT pg_temp.expect_eq(
  $q$SELECT COALESCE((public.claim_scraping_job('worker-1')).id::text, 'none')$q$,
  'none', 'a cancelled job is never handed to a worker');
SELECT pg_temp.expect_eq(
  format($q$SELECT status FROM scraping_jobs WHERE id = %L$q$, :'cancel_job'),
  'cancelled', 'and is recorded as cancelled');

-- Cancellation mid-run tells the worker to stop at its next heartbeat.
SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b1', 'manual') AS midrun_job \gset
RESET ROLE;
SELECT pg_temp.act_as_server();
SELECT public.claim_scraping_job('worker-1');
SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.request_scrape_cancellation(:'midrun_job');
RESET ROLE;
SELECT pg_temp.act_as_server();
SELECT pg_temp.expect_eq(
  format($q$SELECT public.heartbeat_scraping_job(%L, 'worker-1')::text$q$, :'midrun_job'),
  'false', 'a mid-run cancellation is reported at the next heartbeat');
SELECT public.finish_scraping_job(:'midrun_job', 'worker-1', 'cancelled', 0, 0, 0, 0, 'cancelled by admin');

-- ===========================================================
-- Scheduler
-- ===========================================================

UPDATE product_sources SET next_run_at = NOW() - INTERVAL '1 minute'
WHERE id IN ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
-- A disabled source is due but must not be queued.
UPDATE product_sources SET next_run_at = NOW() - INTERVAL '1 minute'
WHERE id = '00000000-0000-0000-0000-0000000000b3';

SELECT pg_temp.expect_eq($q$SELECT public.enqueue_due_scrapes()::text$q$, '2', 'the scheduler queues the two enabled due sources');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraping_jobs
     WHERE source_id = '00000000-0000-0000-0000-0000000000b3'$q$,
  '0', 'and never queues a disabled source');
SELECT pg_temp.expect_true(
  $q$SELECT next_run_at > NOW() FROM product_sources WHERE id = '00000000-0000-0000-0000-0000000000b1'$q$,
  'each queued source is advanced past its due time');

-- Running the scheduler again queues nothing: no duplicates, no overlap.
SELECT pg_temp.expect_eq($q$SELECT public.enqueue_due_scrapes()::text$q$, '0', 'a second scheduler pass queues nothing');

-- ===========================================================
-- Source removal preserves history
-- ===========================================================

-- Give Beta a product and a price point, so there is history to lose.
INSERT INTO products (id, name) VALUES ('00000000-0000-0000-0000-0000000000c1', 'Test Milk 1L');
INSERT INTO source_products (id, product_id, source_id, source_product_id, current_price, product_url)
VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1',
        '00000000-0000-0000-0000-0000000000b2', 'SKU-1', 0.650, 'https://beta.example.bh/p/milk');
INSERT INTO price_history (source_product_id, price, availability)
VALUES ('00000000-0000-0000-0000-0000000000d1', 0.650, 'in_stock');

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a2');
SELECT pg_temp.expect_denied(
  $q$SELECT public.admin_remove_source('00000000-0000-0000-0000-0000000000b2')$q$,
  'a non-admin removes a source');
RESET ROLE;
SELECT pg_temp.act_as_server();

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.expect_eq(
  $q$SELECT (public.admin_remove_source('00000000-0000-0000-0000-0000000000b2')).is_enabled::text$q$,
  'false', 'an admin removes a source, which disables it');
RESET ROLE;
SELECT pg_temp.act_as_server();

SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM price_history WHERE source_product_id = '00000000-0000-0000-0000-0000000000d1'$q$,
  '1', 'removal preserves price history, which a DELETE would have cascaded away');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraping_jobs WHERE source_id = '00000000-0000-0000-0000-0000000000b2'$q$,
  '2', 'and preserves the job history for that source');
SELECT pg_temp.expect_eq(
  $q$SELECT next_run_at IS NULL FROM product_sources WHERE id = '00000000-0000-0000-0000-0000000000b2'$q$,
  'true', 'removal disables any future refresh');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraping_jobs
     WHERE source_id = '00000000-0000-0000-0000-0000000000b2' AND status IN ('pending','running')$q$,
  '0', 'and cancels whatever was queued');

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.expect_error(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b2', 'manual')$q$,
  'a refresh on a removed source');
RESET ROLE;
SELECT pg_temp.act_as_server();

-- The scheduler ignores it from now on.
UPDATE product_sources SET next_run_at = NOW() - INTERVAL '1 minute' WHERE id = '00000000-0000-0000-0000-0000000000b2';
SELECT pg_temp.expect_eq($q$SELECT public.enqueue_due_scrapes()::text$q$, '0', 'the scheduler skips a removed source');

-- ===========================================================
-- Manual refresh quota
-- ===========================================================

INSERT INTO product_sources (id, name, base_url, adapter_type, is_enabled, scrape_frequency_hours)
VALUES ('00000000-0000-0000-0000-0000000000b4', 'Quota Market', 'https://quota.example.bh', 'playwright', true, 6);

-- Pretend the admin has already used the hour's allowance.
INSERT INTO scraping_jobs (source_id, status, trigger_type, requested_by, created_at, completed_at, idempotency_key)
SELECT '00000000-0000-0000-0000-0000000000b4', 'completed', 'manual',
       '00000000-0000-0000-0000-0000000000a1', NOW(), NOW(), 'quota-filler-' || g
FROM generate_series(1, 20) g;

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.expect_error(
  $q$SELECT public.request_scrape('00000000-0000-0000-0000-0000000000b4', 'manual')$q$,
  'a refresh past the hourly quota');
RESET ROLE;
SELECT pg_temp.act_as_server();

SELECT 'ALL JOB CHECKS COMPLETED' AS result;
