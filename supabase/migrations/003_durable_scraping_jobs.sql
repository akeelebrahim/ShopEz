-- ===========================================================
-- 003: Durable scraping jobs, source scheduling, admin controls
-- ===========================================================
--
-- A serverless request can end at any moment, so a refresh must not live in
-- process memory. Everything a run needs is a row: when it is due, how many
-- attempts it has had, which worker holds it, and until when.
--
-- What this migration establishes:
--
--  * Soft deletion of sources. Every table under product_sources cascades
--    (source_products, and price_history under that), so a hard DELETE would
--    erase price history. Removal therefore sets deleted_at, which stops
--    future refreshes and keeps the history.
--  * At most one active job per source, enforced by a partial unique index
--    rather than by application code, so two dispatchers cannot overlap.
--  * Idempotent dispatch, by a unique key, so a double-clicked refresh or a
--    retried webhook produces one job.
--  * Leases. A worker claims a job for a bounded time; if it dies, the lease
--    expires and the job is retried or failed rather than stuck at 'running'.
--  * Authorization rechecked AT EXECUTION, not only at dispatch: a job whose
--    source was disabled or removed between queueing and claiming is cancelled.
--  * An explicit schedule timezone, so "daily" has a defined meaning.
--
-- It also tightens two policies from 001 that checked role = 'admin' without
-- checking approval, so an unapproved account holding the admin role could
-- read scraping jobs and logs. They now require an approved, active admin.
--
-- Recovery: this migration only adds columns, indexes, functions and policies.
-- To roll back, drop the objects created below and restore the two 001
-- policies named at the end. No existing row is deleted or rewritten.

BEGIN;

-- ===========================================================
-- 1. Source scheduling and soft deletion
-- ===========================================================

ALTER TABLE product_sources
  -- "Daily" is meaningless without a zone. Displayed with every schedule.
  ADD COLUMN IF NOT EXISTS schedule_timezone TEXT NOT NULL DEFAULT 'Asia/Bahrain',
  ADD COLUMN IF NOT EXISTS next_run_at TIMESTAMPTZ,
  -- Removal must not cascade away price history; see the header.
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  -- Per-source bounds. A run that ignores these is a run that can cost
  -- unbounded time and bytes on someone else's site.
  ADD COLUMN IF NOT EXISTS max_pages INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS max_products INTEGER NOT NULL DEFAULT 500,
  ADD COLUMN IF NOT EXISTS request_timeout_ms INTEGER NOT NULL DEFAULT 20000,
  ADD COLUMN IF NOT EXISTS max_response_bytes BIGINT NOT NULL DEFAULT 5242880,
  ADD COLUMN IF NOT EXISTS max_concurrency INTEGER NOT NULL DEFAULT 1;

ALTER TABLE product_sources
  DROP CONSTRAINT IF EXISTS product_sources_bounds_positive;
ALTER TABLE product_sources
  ADD CONSTRAINT product_sources_bounds_positive CHECK (
    max_pages BETWEEN 1 AND 100
    AND max_products BETWEEN 1 AND 20000
    AND request_timeout_ms BETWEEN 1000 AND 120000
    AND max_response_bytes BETWEEN 1024 AND 104857600
    AND max_concurrency BETWEEN 1 AND 8
    AND scrape_frequency_hours BETWEEN 1 AND 8760
    AND rate_limit_ms BETWEEN 0 AND 600000
  );

CREATE INDEX IF NOT EXISTS idx_product_sources_due
  ON product_sources(next_run_at)
  WHERE is_enabled AND deleted_at IS NULL;

/**
 * The first scheduled slot strictly after now, computed in one step.
 *
 * If the worker was down for three days, a loop would queue seventy-two
 * missed runs. This skips them and returns the next future slot, so a missed
 * schedule costs one run, not one per missed window.
 */
CREATE OR REPLACE FUNCTION public.next_scrape_slot(p_from TIMESTAMPTZ, p_hours INTEGER)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_secs BIGINT := GREATEST(COALESCE(p_hours, 24), 1)::BIGINT * 3600;
  v_elapsed NUMERIC;
  v_steps BIGINT;
BEGIN
  IF p_from IS NULL THEN
    RETURN NOW() + make_interval(secs => v_secs);
  END IF;
  v_elapsed := EXTRACT(EPOCH FROM (NOW() - p_from));
  IF v_elapsed < 0 THEN
    RETURN p_from;
  END IF;
  v_steps := FLOOR(v_elapsed / v_secs)::BIGINT + 1;
  RETURN p_from + make_interval(secs => (v_steps * v_secs)::DOUBLE PRECISION);
END;
$$;

-- ===========================================================
-- 2. Job durability
-- ===========================================================

ALTER TABLE scraping_jobs
  ADD COLUMN IF NOT EXISTS trigger_type TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (trigger_type IN ('manual', 'scheduled')),
  ADD COLUMN IF NOT EXISTS requested_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3,
  -- Which worker holds the job, and until when. An expired lease is
  -- reclaimable: without this a crashed worker leaves a job 'running' forever.
  ADD COLUMN IF NOT EXISTS locked_by TEXT,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_requested BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

-- At most one pending-or-running job per source. This is what prevents two
-- dispatchers, or a dispatcher and an impatient administrator, from running
-- the same source twice at once.
CREATE UNIQUE INDEX IF NOT EXISTS idx_scraping_jobs_one_active_per_source
  ON scraping_jobs(source_id)
  WHERE status IN ('pending', 'running');

-- Idempotent dispatch, scoped to work that is still in flight. Idempotency
-- protects against queueing the same run twice, not against ever reusing a
-- key: once a job has finished, its key is free again, so an administrator
-- can legitimately refresh the same source twice within one minute.
CREATE UNIQUE INDEX IF NOT EXISTS idx_scraping_jobs_idempotency
  ON scraping_jobs(idempotency_key)
  WHERE idempotency_key IS NOT NULL AND status IN ('pending', 'running');

CREATE INDEX IF NOT EXISTS idx_scraping_jobs_claimable
  ON scraping_jobs(due_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_scraping_jobs_lease
  ON scraping_jobs(lease_expires_at)
  WHERE status = 'running';

-- ===========================================================
-- 3. Who may do what
-- ===========================================================

/**
 * True only for a privileged server session: the SQL editor or a direct
 * connection, or a client holding the service_role key. The worker runs as
 * service_role; a browser never does, because that key must never reach one.
 *
 * The order of these tests matters. `current_user` is useless here, because
 * inside a SECURITY DEFINER function it is the function's owner rather than
 * the caller. `session_user` survives, but on its own it would treat ANY
 * request arriving over a connection that happens to log in as postgres as
 * privileged. So an explicit JWT role claim is decided first and
 * disqualifies the direct-connection path: a request carrying
 * role=authenticated is a browser request whatever socket it came in on.
 * Only a request with no role claim at all is judged by the login role.
 */
CREATE OR REPLACE FUNCTION public.is_privileged_server_session()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE COALESCE(current_setting('request.jwt.claim.role', true), '')
    WHEN 'service_role' THEN true
    WHEN '' THEN session_user IN ('postgres', 'supabase_admin')
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.is_privileged_server_session() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_privileged_server_session() TO authenticated;

-- ===========================================================
-- 4. Dispatch
-- ===========================================================

/** Manual refreshes one administrator may request per hour. */
CREATE OR REPLACE FUNCTION public.manual_scrape_hourly_quota()
RETURNS INTEGER LANGUAGE sql IMMUTABLE AS $$ SELECT 20 $$;

/**
 * Queues a refresh for a source, or returns the job already queued.
 *
 * Idempotent: a manual request is keyed to the minute, so a double-clicked
 * button yields one job. If a job for the source is already pending or
 * running, that job's id comes back rather than an error, because the caller
 * wanted "this source is refreshing" and it is.
 */
CREATE OR REPLACE FUNCTION public.request_scrape(p_source_id UUID, p_trigger_type TEXT DEFAULT 'manual')
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_source public.product_sources;
  v_key TEXT;
  v_due TIMESTAMPTZ := NOW();
  v_recent INTEGER;
  v_id UUID;
BEGIN
  IF p_trigger_type NOT IN ('manual', 'scheduled') THEN
    RAISE EXCEPTION 'Unknown trigger type %', p_trigger_type USING ERRCODE = '22023';
  END IF;

  -- A scheduled dispatch is the server's own; a manual one needs an admin.
  IF p_trigger_type = 'scheduled' THEN
    IF NOT public.is_privileged_server_session() THEN
      RAISE EXCEPTION 'Only the server may queue a scheduled run' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT (public.current_user_is_approved_admin() OR public.is_privileged_server_session()) THEN
      RAISE EXCEPTION 'Only an approved administrator may request a refresh' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_source FROM public.product_sources WHERE id = p_source_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source not found' USING ERRCODE = '23503';
  END IF;
  IF v_source.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Source has been removed' USING ERRCODE = '22023';
  END IF;
  IF NOT v_source.is_enabled THEN
    RAISE EXCEPTION 'Source is disabled' USING ERRCODE = '22023';
  END IF;

  IF p_trigger_type = 'manual' AND auth.uid() IS NOT NULL THEN
    SELECT COUNT(*) INTO v_recent
    FROM public.scraping_jobs
    WHERE requested_by = auth.uid()
      AND trigger_type = 'manual'
      AND created_at > NOW() - INTERVAL '1 hour';
    IF v_recent >= public.manual_scrape_hourly_quota() THEN
      RAISE EXCEPTION 'Manual refresh quota reached, try again later' USING ERRCODE = '53400';
    END IF;
  END IF;

  IF p_trigger_type = 'manual' THEN
    v_key := 'manual:' || p_source_id::TEXT || ':' || to_char(date_trunc('minute', NOW()), 'YYYYMMDDHH24MI');
  ELSE
    v_due := COALESCE(v_source.next_run_at, NOW());
    v_key := 'sched:' || p_source_id::TEXT || ':' || to_char(v_due, 'YYYYMMDDHH24MISS');
  END IF;

  INSERT INTO public.scraping_jobs (source_id, status, trigger_type, requested_by, due_at, idempotency_key)
  VALUES (p_source_id, 'pending', p_trigger_type, auth.uid(), v_due, v_key)
  RETURNING id INTO v_id;

  RETURN v_id;

EXCEPTION
  WHEN unique_violation THEN
    -- Either the same key is in flight, or a job for this source is already
    -- active. Both mean the caller's intent is already satisfied, so return
    -- the job that is actually running or queued. Only an ACTIVE job counts:
    -- handing back a finished job's id would tell the caller a refresh is
    -- under way when none is.
    SELECT id INTO v_id FROM public.scraping_jobs
    WHERE source_id = p_source_id AND status IN ('pending', 'running')
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_id IS NULL THEN
      -- The conflicting job finished between the insert and this lookup.
      -- Retryable rather than wrong.
      RAISE EXCEPTION 'A refresh for this source just finished; retry'
        USING ERRCODE = '40001';
    END IF;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_scrape(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_scrape(UUID, TEXT) TO authenticated;

/**
 * Queues every source that is due, and advances each source's next run past
 * any windows that were missed. Server-side only; called by the scheduler.
 */
CREATE OR REPLACE FUNCTION public.enqueue_due_scrapes()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_source public.product_sources;
  v_queued INTEGER := 0;
  v_key TEXT;
BEGIN
  IF NOT public.is_privileged_server_session() THEN
    RAISE EXCEPTION 'Only the server may run the scheduler' USING ERRCODE = '42501';
  END IF;

  FOR v_source IN
    SELECT * FROM public.product_sources
    WHERE is_enabled
      AND deleted_at IS NULL
      AND next_run_at IS NOT NULL
      AND next_run_at <= NOW()
    ORDER BY next_run_at
  LOOP
    v_key := 'sched:' || v_source.id::TEXT || ':' || to_char(v_source.next_run_at, 'YYYYMMDDHH24MISS');

    INSERT INTO public.scraping_jobs (source_id, status, trigger_type, due_at, idempotency_key)
    VALUES (v_source.id, 'pending', 'scheduled', v_source.next_run_at, v_key)
    ON CONFLICT DO NOTHING;

    IF FOUND THEN
      v_queued := v_queued + 1;
    END IF;

    -- One step past every missed window, so downtime costs one run.
    UPDATE public.product_sources
    SET next_run_at = public.next_scrape_slot(v_source.next_run_at, v_source.scrape_frequency_hours)
    WHERE id = v_source.id;
  END LOOP;

  RETURN v_queued;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_due_scrapes() FROM PUBLIC, anon, authenticated;

-- ===========================================================
-- 5. Claiming and finishing
-- ===========================================================

/**
 * Hands one due job to a worker, under a lease.
 *
 * SKIP LOCKED means several workers can poll at once without handing the same
 * job to two of them. Before selecting, jobs whose source has since been
 * disabled or removed are cancelled: authorization and source settings are
 * rechecked HERE, at execution, not merely when the job was queued.
 */
CREATE OR REPLACE FUNCTION public.claim_scraping_job(p_worker TEXT, p_lease_seconds INTEGER DEFAULT 300)
RETURNS public.scraping_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.scraping_jobs;
BEGIN
  IF NOT public.is_privileged_server_session() THEN
    RAISE EXCEPTION 'Only the worker may claim a job' USING ERRCODE = '42501';
  END IF;
  IF p_worker IS NULL OR btrim(p_worker) = '' THEN
    RAISE EXCEPTION 'A worker identity is required' USING ERRCODE = '22023';
  END IF;

  -- Recheck the source at execution time.
  UPDATE public.scraping_jobs j
  SET status = 'cancelled',
      completed_at = NOW(),
      last_error = 'Source was disabled or removed before the run started'
  WHERE j.status = 'pending'
    AND EXISTS (
      SELECT 1 FROM public.product_sources s
      WHERE s.id = j.source_id AND (NOT s.is_enabled OR s.deleted_at IS NOT NULL)
    );

  -- Honour a cancellation requested while the job sat in the queue.
  UPDATE public.scraping_jobs
  SET status = 'cancelled', completed_at = NOW(), last_error = 'Cancelled before the run started'
  WHERE status = 'pending' AND cancel_requested;

  SELECT * INTO v_job
  FROM public.scraping_jobs
  WHERE status = 'pending' AND due_at <= NOW()
  ORDER BY due_at, created_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  UPDATE public.scraping_jobs
  SET status = 'running',
      started_at = COALESCE(started_at, NOW()),
      attempts = attempts + 1,
      locked_by = p_worker,
      lease_expires_at = NOW() + make_interval(secs => GREATEST(COALESCE(p_lease_seconds, 300), 30)),
      last_error = NULL
  WHERE id = v_job.id
  RETURNING * INTO v_job;

  RETURN v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_scraping_job(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;

/** Extends a lease while a long run is still making progress. */
CREATE OR REPLACE FUNCTION public.heartbeat_scraping_job(p_job_id UUID, p_worker TEXT, p_lease_seconds INTEGER DEFAULT 300)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cancelled BOOLEAN;
BEGIN
  IF NOT public.is_privileged_server_session() THEN
    RAISE EXCEPTION 'Only the worker may heartbeat a job' USING ERRCODE = '42501';
  END IF;

  UPDATE public.scraping_jobs
  SET lease_expires_at = NOW() + make_interval(secs => GREATEST(COALESCE(p_lease_seconds, 300), 30))
  WHERE id = p_job_id AND locked_by = p_worker AND status = 'running'
  RETURNING cancel_requested INTO v_cancelled;

  IF NOT FOUND THEN
    RETURN false; -- lease lost; the worker must stop
  END IF;

  -- false tells the worker to stop: cancellation was requested mid-run.
  RETURN NOT v_cancelled;
END;
$$;

REVOKE ALL ON FUNCTION public.heartbeat_scraping_job(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;

/** Records a finished run and schedules the source's next one. */
CREATE OR REPLACE FUNCTION public.finish_scraping_job(
  p_job_id UUID,
  p_worker TEXT,
  p_status TEXT,
  p_products_found INTEGER DEFAULT 0,
  p_products_added INTEGER DEFAULT 0,
  p_products_updated INTEGER DEFAULT 0,
  p_products_errored INTEGER DEFAULT 0,
  p_error_message TEXT DEFAULT NULL
)
RETURNS public.scraping_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.scraping_jobs;
BEGIN
  IF NOT public.is_privileged_server_session() THEN
    RAISE EXCEPTION 'Only the worker may finish a job' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('completed', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'A job must finish as completed, failed or cancelled' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job FROM public.scraping_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job not found' USING ERRCODE = '23503';
  END IF;
  IF v_job.locked_by IS DISTINCT FROM p_worker OR v_job.status <> 'running' THEN
    RAISE EXCEPTION 'Job is not held by this worker' USING ERRCODE = '42501';
  END IF;

  -- A failure with attempts left goes back to the queue rather than ending.
  IF p_status = 'failed' AND v_job.attempts < v_job.max_attempts THEN
    UPDATE public.scraping_jobs
    SET status = 'pending',
        locked_by = NULL,
        lease_expires_at = NULL,
        -- Back off: one minute, then two, then four.
        due_at = NOW() + make_interval(secs => (60 * power(2, GREATEST(v_job.attempts - 1, 0)))::DOUBLE PRECISION),
        last_error = p_error_message,
        products_found = p_products_found,
        products_errored = p_products_errored
    WHERE id = p_job_id
    RETURNING * INTO v_job;
  ELSE
    UPDATE public.scraping_jobs
    SET status = p_status,
        completed_at = NOW(),
        locked_by = NULL,
        lease_expires_at = NULL,
        products_found = p_products_found,
        products_added = p_products_added,
        products_updated = p_products_updated,
        products_errored = p_products_errored,
        error_message = p_error_message,
        last_error = p_error_message
    WHERE id = p_job_id
    RETURNING * INTO v_job;
  END IF;

  -- Record the attempt on the source, and set the next scheduled run. A
  -- failure still advances the schedule: the source keeps its last good data
  -- and is retried on its own cadence rather than hammered.
  UPDATE public.product_sources
  SET status = CASE WHEN p_status = 'completed' THEN 'idle' WHEN p_status = 'failed' THEN 'error' ELSE status END,
      last_sync_at = CASE WHEN p_status = 'completed' THEN NOW() ELSE last_sync_at END,
      next_run_at = public.next_scrape_slot(COALESCE(next_run_at, NOW()), scrape_frequency_hours)
  WHERE id = v_job.source_id
    AND deleted_at IS NULL
    AND v_job.status IN ('completed', 'failed', 'cancelled');

  RETURN v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_scraping_job(UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated;

/**
 * Returns jobs whose lease expired back to the queue, or fails them once
 * their attempts are spent. Without this a worker that dies mid-run leaves
 * its job 'running' forever and the source is never refreshed again.
 */
CREATE OR REPLACE FUNCTION public.reclaim_expired_scraping_jobs()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  IF NOT public.is_privileged_server_session() THEN
    RAISE EXCEPTION 'Only the server may reclaim jobs' USING ERRCODE = '42501';
  END IF;

  WITH expired AS (
    SELECT id, attempts, max_attempts
    FROM public.scraping_jobs
    WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at < NOW()
    FOR UPDATE SKIP LOCKED
  ), requeued AS (
    UPDATE public.scraping_jobs j
    SET status = 'pending', locked_by = NULL, lease_expires_at = NULL, due_at = NOW(),
        last_error = 'Worker lease expired; requeued'
    FROM expired e
    WHERE j.id = e.id AND e.attempts < e.max_attempts
    RETURNING j.id
  ), given_up AS (
    UPDATE public.scraping_jobs j
    SET status = 'failed', completed_at = NOW(), locked_by = NULL, lease_expires_at = NULL,
        error_message = 'Worker lease expired and attempts were exhausted',
        last_error = 'Worker lease expired and attempts were exhausted'
    FROM expired e
    WHERE j.id = e.id AND e.attempts >= e.max_attempts
    RETURNING j.id
  )
  SELECT (SELECT COUNT(*) FROM requeued) + (SELECT COUNT(*) FROM given_up) INTO v_count;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.reclaim_expired_scraping_jobs() FROM PUBLIC, anon, authenticated;

-- ===========================================================
-- 6. Administrator controls
-- ===========================================================

/** Asks a running or queued job to stop. The worker honours it at its next heartbeat. */
CREATE OR REPLACE FUNCTION public.request_scrape_cancellation(p_job_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.current_user_is_approved_admin() OR public.is_privileged_server_session()) THEN
    RAISE EXCEPTION 'Only an approved administrator may cancel a run' USING ERRCODE = '42501';
  END IF;

  UPDATE public.scraping_jobs
  SET cancel_requested = true
  WHERE id = p_job_id AND status IN ('pending', 'running');

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.request_scrape_cancellation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_scrape_cancellation(UUID) TO authenticated;

/**
 * Removes a source without destroying history. Sets deleted_at, disables it,
 * and cancels anything queued. Price history and past shopping data survive,
 * which a DELETE would cascade away.
 */
CREATE OR REPLACE FUNCTION public.admin_remove_source(p_source_id UUID)
RETURNS public.product_sources
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_source public.product_sources;
BEGIN
  IF NOT (public.current_user_is_approved_admin() OR public.is_privileged_server_session()) THEN
    RAISE EXCEPTION 'Only an approved administrator may remove a source' USING ERRCODE = '42501';
  END IF;

  UPDATE public.product_sources
  SET deleted_at = NOW(), deleted_by = auth.uid(), is_enabled = false, status = 'disabled', next_run_at = NULL
  WHERE id = p_source_id AND deleted_at IS NULL
  RETURNING * INTO v_source;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source not found or already removed' USING ERRCODE = '23503';
  END IF;

  UPDATE public.scraping_jobs
  SET status = 'cancelled', completed_at = NOW(), cancel_requested = true,
      last_error = 'Source was removed'
  WHERE source_id = p_source_id AND status IN ('pending', 'running');

  RETURN v_source;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_source(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_source(UUID) TO authenticated;

-- Approved admins manage sources directly; reads stay open to approved users
-- so the catalogue can name its sources.
DROP POLICY IF EXISTS "sources_select_authenticated" ON product_sources;
CREATE POLICY "sources_select_approved"
ON product_sources FOR SELECT
TO authenticated
USING (public.current_user_is_approved() OR public.current_user_is_approved_admin());

CREATE POLICY "sources_insert_admin"
ON product_sources FOR INSERT
TO authenticated
WITH CHECK (public.current_user_is_approved_admin());

CREATE POLICY "sources_update_admin"
ON product_sources FOR UPDATE
TO authenticated
USING (public.current_user_is_approved_admin())
WITH CHECK (public.current_user_is_approved_admin());

-- No DELETE policy on purpose: removal goes through admin_remove_source so
-- that history is never cascaded away.

-- 001 checked role = 'admin' without checking approval, so an unapproved
-- account holding the admin role could read job and log rows.
DROP POLICY IF EXISTS "scraping_jobs_select_admin" ON scraping_jobs;
CREATE POLICY "scraping_jobs_select_approved_admin"
ON scraping_jobs FOR SELECT
TO authenticated
USING (public.current_user_is_approved_admin());

DROP POLICY IF EXISTS "scraping_logs_select_admin" ON scraping_logs;
CREATE POLICY "scraping_logs_select_approved_admin"
ON scraping_logs FOR SELECT
TO authenticated
USING (public.current_user_is_approved_admin());

-- Jobs are written only by the functions above, which run as SECURITY
-- DEFINER, and by service_role, which bypasses RLS. No INSERT, UPDATE or
-- DELETE policy exists for `authenticated`, so a browser cannot forge a job.

-- Give existing enabled sources a first scheduled run.
UPDATE product_sources
SET next_run_at = public.next_scrape_slot(NOW(), scrape_frequency_hours)
WHERE next_run_at IS NULL AND is_enabled AND deleted_at IS NULL;

COMMIT;
