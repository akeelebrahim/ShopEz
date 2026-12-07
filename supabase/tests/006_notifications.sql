-- ===========================================================
-- Tests for 006_notifications_and_totals.sql
-- ===========================================================
-- DISPOSABLE LOCAL DATABASE ONLY. Never run against a Supabase project.
--
-- Setup: a FRESH disposable database, then apply in order
--   supabase/tests/stub_auth.sql
--   supabase/migrations/001_initial_schema.sql
--   (grants, see stub_auth.sql)
--   supabase/migrations/002_auth_approval.sql
--   supabase/migrations/005_list_access.sql
--   supabase/migrations/006_notifications_and_totals.sql
--   this file
--
-- Expected: a run of PASS notices and ALL NOTIFICATION CHECKS COMPLETED.
--
-- The two defects this migration fixes are named DEFECT A and DEFECT B.
-- Against migration 001 both of those checks fail: a user could rewrite a
-- notification, and any signed-in user could read the totals of any list.
--
-- Note that stub_auth.sql grants ALL on every table to `authenticated`, which
-- is wider than Supabase's own defaults. The migration revokes what it must,
-- so these checks exercise the revokes as well as the policies — if the
-- REVOKE lines were dropped, the column tests here would start failing.

\set ON_ERROR_STOP 1

CREATE OR REPLACE FUNCTION pg_temp.expect_denied(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (not denied): %', label;
EXCEPTION
  WHEN insufficient_privilege THEN RAISE NOTICE 'PASS denied: %', label;
END $$;

/** A write that RLS refuses silently: allowed to run, but changes nothing. */
CREATE OR REPLACE FUNCTION pg_temp.expect_no_rows_changed(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  EXECUTE stmt;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL %: % row(s) changed, expected none', label, n;
  END IF;
  RAISE NOTICE 'PASS no rows changed: %', label;
EXCEPTION
  WHEN insufficient_privilege THEN RAISE NOTICE 'PASS denied outright: %', label;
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

CREATE OR REPLACE FUNCTION pg_temp.act_as(p_sub text, p_role text DEFAULT 'authenticated')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_sub, false);
  PERFORM set_config('request.jwt.claim.role', p_role, false);
END $$;

-- ===========================================================
-- Fixtures: two approved users, a list owned by the first, and one
-- notification addressed to each.
-- ===========================================================

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-0000000006a1', 'anna@test.invalid', NOW()),
 ('00000000-0000-0000-0000-0000000006a2', 'badr@test.invalid', NOW());

UPDATE profiles SET approval_status = 'approved', display_name = 'Anna'
  WHERE id = '00000000-0000-0000-0000-0000000006a1';
UPDATE profiles SET approval_status = 'approved', display_name = 'Badr'
  WHERE id = '00000000-0000-0000-0000-0000000006a2';

INSERT INTO shopping_lists (id, owner_id, name, status) VALUES
 ('00000000-0000-0000-0000-0000000006f1', '00000000-0000-0000-0000-0000000006a1', 'Annas list', 'active');

INSERT INTO shopping_list_items (id, list_id, custom_name, quantity, unit, status, actual_price, purchased_quantity) VALUES
 ('00000000-0000-0000-0000-0000000006b1', '00000000-0000-0000-0000-0000000006f1', 'Milk', 2, 'L', 'purchased', 0.650, 2),
 ('00000000-0000-0000-0000-0000000006b2', '00000000-0000-0000-0000-0000000006f1', 'Rice', 1, 'kg', 'pending', NULL, NULL);

INSERT INTO notifications (id, user_id, type, title, message) VALUES
 ('00000000-0000-0000-0000-0000000006c1', '00000000-0000-0000-0000-0000000006a1', 'system', 'For Anna', 'Hello Anna'),
 ('00000000-0000-0000-0000-0000000006c2', '00000000-0000-0000-0000-0000000006a2', 'system', 'For Badr', 'Hello Badr');

SET ROLE authenticated;

-- ===========================================================
-- Reading
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000006a1');

SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM notifications$q$,
  '1', 'a user sees only their own notifications');
SELECT pg_temp.expect_eq(
  $q$SELECT title FROM notifications$q$,
  'For Anna', 'and it is the one addressed to them');

-- ===========================================================
-- Marking read, which is the one thing a user may do
-- ===========================================================

SELECT pg_temp.expect_eq(
  $q$WITH u AS (
       UPDATE notifications SET is_read = true
       WHERE id = '00000000-0000-0000-0000-0000000006c1' RETURNING 1)
     SELECT COUNT(*)::text FROM u$q$,
  '1', 'a user can mark their own notification read');

SELECT pg_temp.expect_eq(
  $q$SELECT is_read::text FROM notifications WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'true', 'and the flag stuck');

SELECT pg_temp.expect_eq(
  $q$WITH u AS (
       UPDATE notifications SET is_read = false
       WHERE id = '00000000-0000-0000-0000-0000000006c1' RETURNING 1)
     SELECT COUNT(*)::text FROM u$q$,
  '1', 'and can mark it unread again');

-- Somebody else's notification is invisible, so the statement matches no row.
-- It is refused silently, which is why this uses expect_no_rows_changed.
SELECT pg_temp.expect_no_rows_changed(
  $q$UPDATE notifications SET is_read = true WHERE id = '00000000-0000-0000-0000-0000000006c2'$q$,
  'a user cannot mark somebody elses notification read');

-- ===========================================================
-- DEFECT A: a user cannot rewrite a notification
-- ===========================================================
--
-- Migration 001's notifications_update_own had USING and no WITH CHECK, and
-- `authenticated` held UPDATE on every column. Each of these statements
-- succeeded against 001. Each is now a hard error: the column grant stops the
-- statement before the trigger, and the trigger stops anything a column grant
-- cannot express.

SELECT pg_temp.expect_denied(
  $q$UPDATE notifications SET title = 'Your account was approved'
     WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'DEFECT A: a user cannot rewrite a notification title');

SELECT pg_temp.expect_denied(
  $q$UPDATE notifications SET message = 'Send money to this account'
     WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'DEFECT A: nor its message');

SELECT pg_temp.expect_denied(
  $q$UPDATE notifications SET type = 'price_drop'
     WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'DEFECT A: nor its type');

SELECT pg_temp.expect_denied(
  $q$UPDATE notifications SET data = '{"list_id": "whatever"}'::jsonb
     WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'DEFECT A: nor its data');

SELECT pg_temp.expect_denied(
  $q$UPDATE notifications SET created_at = NOW() - INTERVAL '1 year'
     WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'DEFECT A: nor its timestamp');

-- The one that mattered most: handing a notification to another user. The
-- WITH CHECK clause refuses it even where a column grant would not.
SELECT pg_temp.expect_denied(
  $q$UPDATE notifications SET user_id = '00000000-0000-0000-0000-0000000006a2'
     WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'DEFECT A: nor move it into another users inbox');

-- The row survived all of that unchanged.
SELECT pg_temp.expect_eq(
  $q$SELECT title || '|' || message || '|' || type || '|' || user_id::text
     FROM notifications WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'For Anna|Hello Anna|system|00000000-0000-0000-0000-0000000006a1',
  'the notification is exactly as it was written');

-- ===========================================================
-- Creating and deleting
-- ===========================================================

SELECT pg_temp.expect_denied(
  $q$INSERT INTO notifications (user_id, type, title, message)
     VALUES ('00000000-0000-0000-0000-0000000006a1', 'system', 'Forged', 'Trust me')$q$,
  'a user cannot write themselves a notification');

SELECT pg_temp.expect_denied(
  $q$INSERT INTO notifications (user_id, type, title, message)
     VALUES ('00000000-0000-0000-0000-0000000006a2', 'system', 'Forged', 'Trust me')$q$,
  'nor write one to somebody else');

SELECT pg_temp.expect_denied(
  $q$DELETE FROM notifications WHERE id = '00000000-0000-0000-0000-0000000006c1'$q$,
  'nor delete their own');

SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM notifications$q$,
  '1', 'nothing was created or destroyed');

-- ===========================================================
-- DEFECT B: list totals follow list access
-- ===========================================================
--
-- calculate_list_totals is SECURITY DEFINER, so it reads past RLS. Against
-- migration 001 it took any list id from any signed-in caller and answered.

SELECT pg_temp.expect_eq(
  $q$SELECT item_count::text FROM public.calculate_list_totals('00000000-0000-0000-0000-0000000006f1')$q$,
  '2', 'the owner can total their own list');

-- 0.650 x 2. NUMERIC multiplication widens the scale, so the figure comes
-- back as 1.300000; the cast is the currency's own three places. The point of
-- the check is the value: 1.300 dinars, not 1300 and not 0.650.
SELECT pg_temp.expect_eq(
  $q$SELECT actual_total::numeric(10,3)::text
     FROM public.calculate_list_totals('00000000-0000-0000-0000-0000000006f1')$q$,
  '1.300', 'and the money adds up in dinars with three decimals');

SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000006a2');

SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$,
  '0', 'the other user cannot see the list');

SELECT pg_temp.expect_denied(
  $q$SELECT item_count FROM public.calculate_list_totals('00000000-0000-0000-0000-0000000006f1')$q$,
  'DEFECT B: nor total a list they cannot see');

-- A list that does not exist is refused the same way, so the error does not
-- disclose which ids are real.
SELECT pg_temp.expect_denied(
  $q$SELECT item_count FROM public.calculate_list_totals('00000000-0000-0000-0000-0000000000ff')$q$,
  'DEFECT B: and a list id that does not exist is refused identically');

-- ===========================================================
-- The service role is not held to any of this
-- ===========================================================

RESET ROLE;
SET ROLE service_role;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000006a1', 'service_role');

SELECT pg_temp.expect_eq(
  $q$WITH i AS (
       INSERT INTO notifications (user_id, type, title, message)
       VALUES ('00000000-0000-0000-0000-0000000006a1', 'list_assigned', 'Shared with you', 'Anna shared a list')
       RETURNING 1)
     SELECT COUNT(*)::text FROM i$q$,
  '1', 'the service role writes notifications');

SELECT pg_temp.expect_eq(
  $q$WITH u AS (
       UPDATE notifications SET title = 'Corrected by the system'
       WHERE id = '00000000-0000-0000-0000-0000000006c1' RETURNING 1)
     SELECT COUNT(*)::text FROM u$q$,
  '1', 'and may correct one, which the trigger exempts it from');

RESET ROLE;

DO $$ BEGIN RAISE NOTICE 'ALL NOTIFICATION CHECKS COMPLETED'; END $$;
