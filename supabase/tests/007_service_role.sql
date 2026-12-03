-- ===========================================================
-- Tests for 007_service_role_detection.sql
-- ===========================================================
-- DISPOSABLE LOCAL DATABASE ONLY. Never run against a Supabase project.
--
-- Setup: a FRESH disposable database, then apply in order
--   supabase/tests/stub_auth.sql, migration 001, stub_auth.sql again (grants),
--   migrations 002, 003, 005, 006, 007, then this file.
--
-- Expected: a run of PASS notices and ALL SERVICE ROLE CHECKS COMPLETED.
--
-- WHY THIS SUITE EXISTS. Every other suite sets `request.jwt.claim.role`, the
-- per-claim setting. Real PostgREST sets only `request.jwt.claims`, one JSON
-- document. The other suites therefore tested a path production never takes,
-- and the live service-role key was refused while all of them passed. Here the
-- role is set ONLY the way PostgREST sets it, and the per-claim setting is
-- cleared before every check.

\set ON_ERROR_STOP 1

CREATE OR REPLACE FUNCTION pg_temp.expect_eq(q text, want text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  EXECUTE q INTO got;
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL %: got % want %', label, COALESCE(got, 'NULL'), COALESCE(want, 'NULL');
  END IF;
  RAISE NOTICE 'PASS %: %', label, COALESCE(got, 'NULL');
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_denied(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (not denied): %', label;
EXCEPTION
  WHEN insufficient_privilege THEN RAISE NOTICE 'PASS denied: %', label;
END $$;

/**
 * The way PostgREST does it: one JSON setting and no per-claim settings, then
 * a switch to the database role the claim names. p_db_role lets a check claim
 * one role while running as another, for the odd cases.
 */
CREATE OR REPLACE FUNCTION pg_temp.as_postgrest(p_role text, p_sub text DEFAULT '', p_db_role text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.role', '', false);
  PERFORM set_config('request.jwt.claim.sub', '', false);
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', p_role, 'sub', NULLIF(p_sub, ''))::text, false);
  EXECUTE format('SET ROLE %I', COALESCE(p_db_role, p_role));
END $$;

-- ===========================================================
-- Connect the way production does
-- ===========================================================
--
-- PostgREST connects as `authenticator` and switches role per request. So
-- session_user is `authenticator` on every API call. A suite that stays
-- connected as `postgres` passes for the wrong reason: the old check fell
-- through to `session_user IN ('postgres', ...)`, which is true here and false
-- in production. This was found by running the suite without migration 007 and
-- watching the service-role check still pass.

DO $$ BEGIN CREATE ROLE authenticator NOINHERIT LOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT anon, authenticated, service_role TO authenticator;
GRANT USAGE ON SCHEMA public, auth TO authenticator;
-- Supabase's default privileges give service_role EXECUTE on every function in
-- public, including ones created later by migrations. The stub grants ran
-- before the migrations, so repeat that one grant here. Only service_role:
-- granting more would hide a REVOKE a migration relies on.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Fixtures, written as postgres before switching.
INSERT INTO auth.users (id, email, email_confirmed_at)
  VALUES ('00000000-0000-0000-0000-0000000007a1', 'seven@test.invalid', NOW());
INSERT INTO notifications (id, user_id, type, title, message)
  VALUES ('00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000007a1',
          'system', 'Original', 'Original');

SET SESSION AUTHORIZATION authenticator;
SELECT pg_temp.expect_eq($q$SELECT session_user::text$q$, 'authenticator',
  'the session is connected as authenticator, as PostgREST is');

-- ===========================================================
-- jwt_role() reads either form
-- ===========================================================

SELECT pg_temp.as_postgrest('service_role');
SELECT pg_temp.expect_eq($q$SELECT public.jwt_role()$q$, 'service_role',
  'the role is read from request.jwt.claims alone');

SELECT set_config('request.jwt.claims', '', false);
SELECT set_config('request.jwt.claim.role', 'service_role', false);
SELECT pg_temp.expect_eq($q$SELECT public.jwt_role()$q$, 'service_role',
  'and still from the per-claim setting, so nothing that worked stops working');

SELECT set_config('request.jwt.claim.role', '', false);
SELECT pg_temp.expect_eq($q$SELECT public.jwt_role()$q$, '',
  'and is empty when neither is set');

-- ===========================================================
-- The check the worker depends on
-- ===========================================================

SELECT pg_temp.as_postgrest('service_role');
SELECT pg_temp.expect_eq($q$SELECT public.is_privileged_server_session()::text$q$, 'true',
  'DEFECT: the service role is recognised when only request.jwt.claims is set');

SELECT pg_temp.as_postgrest('authenticated', '00000000-0000-0000-0000-0000000007a1');
SELECT pg_temp.expect_eq($q$SELECT public.is_privileged_server_session()::text$q$, 'false',
  'a signed-in user is not');

SELECT pg_temp.as_postgrest('', '', 'authenticated');
SELECT pg_temp.expect_eq($q$SELECT public.is_privileged_server_session()::text$q$, 'false',
  'a session with no role claim at all is not privileged: authenticator is not postgres');

-- A role claim of something unexpected must not fall through to the
-- session_user branch, which is only for an unset role.
SELECT pg_temp.as_postgrest('supabase_admin', '', 'authenticated');
SELECT pg_temp.expect_eq($q$SELECT public.is_privileged_server_session()::text$q$, 'false',
  'a role claim naming a privileged database user is not trusted');

-- ===========================================================
-- The worker's own RPC, called the way the worker calls it
-- ===========================================================

SELECT pg_temp.as_postgrest('service_role');
SELECT pg_temp.expect_eq($q$SELECT public.reclaim_expired_scraping_jobs()::text$q$, '0',
  'DEFECT: the worker may reclaim jobs as the real service role (nothing to reclaim yet)');

SELECT pg_temp.as_postgrest('authenticated', '00000000-0000-0000-0000-0000000007a1');
SELECT pg_temp.expect_denied($q$SELECT public.reclaim_expired_scraping_jobs()$q$,
  'and a signed-in user still may not');

SELECT pg_temp.as_postgrest('anon');
SELECT pg_temp.expect_denied($q$SELECT public.reclaim_expired_scraping_jobs()$q$,
  'nor an anonymous caller');

-- ===========================================================
-- The two other places that asked the same question
-- ===========================================================

SELECT pg_temp.as_postgrest('service_role');
SELECT pg_temp.expect_eq(
  $q$WITH u AS (UPDATE notifications SET title = 'Corrected'
       WHERE id = '00000000-0000-0000-0000-0000000007c1' RETURNING 1)
     SELECT COUNT(*)::text FROM u$q$,
  '1', 'DEFECT: the service role may correct a notification, recognised from the JSON setting');

SELECT pg_temp.expect_eq(
  $q$WITH u AS (UPDATE profiles SET approval_status = 'approved'
       WHERE id = '00000000-0000-0000-0000-0000000007a1' RETURNING 1)
     SELECT COUNT(*)::text FROM u$q$,
  '1', 'DEFECT: and may change a profile approval, recognised from the JSON setting');

SELECT pg_temp.as_postgrest('authenticated', '00000000-0000-0000-0000-0000000007a1');
-- request.jwt.claim.sub is not set, so the stub's auth.uid() is null; give it
-- the per-claim sub it understands without touching the role setting.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', false);

SELECT pg_temp.expect_denied(
  $q$UPDATE notifications SET title = 'Forged' WHERE id = '00000000-0000-0000-0000-0000000007c1'$q$,
  'a signed-in user still cannot rewrite a notification');

SELECT pg_temp.expect_denied(
  $q$UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000007a1'$q$,
  'and still cannot make themselves an admin');

RESET ROLE;
RESET SESSION AUTHORIZATION;
DO $$ BEGIN RAISE NOTICE 'ALL SERVICE ROLE CHECKS COMPLETED'; END $$;
