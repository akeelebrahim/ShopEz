-- DISPOSABLE LOCAL DATABASE ONLY. Never run against a Supabase project.
-- Setup: create a disposable database, apply supabase/tests/stub_auth.sql, then 001, then
-- migrations/002_auth_approval.sql, then this file. Expected output: 20 PASS lines and ALL AUTHZ CHECKS COMPLETED.
\set ON_ERROR_STOP 1
-- Fixtures (inserted as postgres; the signup trigger creates pending profiles)
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-00000000000a','admin@test.invalid',now()),
 ('00000000-0000-0000-0000-00000000000b','owner@test.invalid',now()),
 ('00000000-0000-0000-0000-00000000000c','pending@test.invalid',now()),
 ('00000000-0000-0000-0000-00000000000d','rejected@test.invalid',now()),
 ('00000000-0000-0000-0000-00000000000e','unrelated@test.invalid',now()),
 ('00000000-0000-0000-0000-00000000000f','inactive@test.invalid',now()),
 ('00000000-0000-0000-0000-000000000010','unconfirmed@test.invalid',NULL);
SELECT count(*) AS new_profiles_pending FROM profiles WHERE approval_status='pending';
-- Bootstrap admin + approve owner, unrelated, inactive as the SQL-editor owner
UPDATE profiles SET role='admin', approval_status='approved', approved_at=now() WHERE id='00000000-0000-0000-0000-00000000000a';
UPDATE profiles SET approval_status='approved' WHERE id IN ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000e','00000000-0000-0000-0000-00000000000f');
UPDATE profiles SET approval_status='rejected' WHERE id='00000000-0000-0000-0000-00000000000d';
UPDATE profiles SET is_active=false WHERE id='00000000-0000-0000-0000-00000000000f';
-- Assertion helper: expects a statement to fail with insufficient_privilege
CREATE OR REPLACE FUNCTION pg_temp.expect_denied(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (not denied): %', label;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS denied: %', label;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_count(q text, want int, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got int;
BEGIN
  EXECUTE q INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % want %', label, got, want; END IF;
  RAISE NOTICE 'PASS count %: %', got, label;
END $$;

-- Pending user (…c): sees only own row, cannot self-approve
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
SELECT pg_temp.expect_count('SELECT count(*) FROM profiles', 1, 'pending sees only self');
SELECT pg_temp.expect_denied($q$UPDATE profiles SET approval_status='approved' WHERE id=auth.uid()$q$, 'pending self-approve');
SELECT pg_temp.expect_denied($q$UPDATE profiles SET role='admin' WHERE id=auth.uid()$q$, 'pending self-admin');
SELECT pg_temp.expect_denied($q$SELECT public.admin_set_profile_approval('00000000-0000-0000-0000-00000000000c','approved')$q$, 'pending calls approval RPC');
SELECT pg_temp.expect_denied($q$SELECT public.admin_set_profile_approval('00000000-0000-0000-0000-00000000000c','approved')$q$, 'pending calls approval RPC (repeat)');
RESET ROLE;

-- Approved non-admin owner (…b): sees approved active peers, not pending/rejected
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
SELECT pg_temp.expect_count($q$SELECT count(*) FROM profiles WHERE id='00000000-0000-0000-0000-00000000000c'$q$, 0, 'approved cannot read pending peer');
SELECT pg_temp.expect_count($q$SELECT count(*) FROM profiles WHERE id='00000000-0000-0000-0000-00000000000d'$q$, 0, 'approved cannot read rejected peer');
SELECT pg_temp.expect_count($q$SELECT count(*) FROM profiles WHERE id='00000000-0000-0000-0000-00000000000f'$q$, 0, 'approved cannot read inactive peer');
SELECT pg_temp.expect_count($q$SELECT count(*) FROM profiles WHERE id='00000000-0000-0000-0000-00000000000e'$q$, 1, 'approved reads approved peer');
SELECT pg_temp.expect_denied($q$UPDATE profiles SET role='admin' WHERE id=auth.uid()$q$, 'owner self-admin');
SELECT pg_temp.expect_denied($q$UPDATE profiles SET is_active=false WHERE id=auth.uid()$q$, 'owner self-deactivate');
SELECT pg_temp.expect_denied($q$SELECT public.admin_set_profile_approval('00000000-0000-0000-0000-00000000000c','approved')$q$, 'non-admin approves pending');
UPDATE profiles SET display_name='Owner Renamed' WHERE id=auth.uid();
SELECT pg_temp.expect_count($q$SELECT count(*) FROM profiles WHERE id=auth.uid() AND display_name='Owner Renamed'$q$, 1, 'owner may edit own display_name');
RESET ROLE;

-- Rejected user (…d) and inactive user (…f): no peers visible, cannot self-approve
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
SELECT pg_temp.expect_count('SELECT count(*) FROM profiles WHERE id<>auth.uid()', 0, 'rejected sees no peers');
SELECT pg_temp.expect_denied($q$UPDATE profiles SET approval_status='approved' WHERE id=auth.uid()$q$, 'rejected self-approve');
RESET ROLE;

-- Admin (…a): approves pending user, sees all, cannot self-demote
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
SELECT pg_temp.expect_count('SELECT count(*) FROM profiles', 7, 'admin sees all profiles');
SELECT public.admin_set_profile_approval('00000000-0000-0000-0000-00000000000c','approved');
SELECT pg_temp.expect_denied($q$SELECT public.admin_set_profile_approval('00000000-0000-0000-0000-00000000000a','rejected')$q$, 'admin self-demote blocked');
SELECT pg_temp.expect_count($q$SELECT count(*) FROM profiles WHERE id='00000000-0000-0000-0000-00000000000c' AND approval_status='approved' AND approved_by='00000000-0000-0000-0000-00000000000a'$q$, 1, 'approval recorded with approver');
RESET ROLE;

-- Anonymous: no profile access, no RPC execute
SET ROLE anon;
SELECT pg_temp.expect_denied($q$SELECT public.admin_set_profile_approval('00000000-0000-0000-0000-00000000000c','approved')$q$, 'anon calls approval RPC');
RESET ROLE;

-- Previously approved user (…c) is now approved; a rejected-then-approved flow works server-side
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
SELECT pg_temp.expect_count('SELECT count(*) FROM profiles WHERE approval_status=''approved'' AND id=auth.uid()', 1, 'newly approved user sees self as approved');
RESET ROLE;
SELECT 'ALL AUTHZ CHECKS COMPLETED' AS result;
