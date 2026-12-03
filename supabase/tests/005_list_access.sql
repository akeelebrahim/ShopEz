-- ===========================================================
-- Tests for 005_list_access.sql
-- ===========================================================
-- DISPOSABLE LOCAL DATABASE ONLY. Never run against a Supabase project.
--
-- Setup: a FRESH disposable database, then apply in order
--   supabase/tests/stub_auth.sql
--   supabase/migrations/001_initial_schema.sql
--   (grants, see stub_auth.sql)
--   supabase/migrations/002_auth_approval.sql
--   supabase/migrations/005_list_access.sql
--   this file
--
-- Expected: a run of PASS notices and ALL LIST ACCESS CHECKS COMPLETED.
--
-- The five defects this migration fixes each have a test named after them,
-- marked DEFECT. Those are the ones to look at first: each one passed
-- against migration 001 in the wrong direction.

\set ON_ERROR_STOP 1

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
-- Fixtures: an owner, a planner, a shopper, a stranger, a pending account
-- ===========================================================

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-00000000e001', 'owner@test.invalid',    NOW()),
 ('00000000-0000-0000-0000-00000000e002', 'planner@test.invalid',  NOW()),
 ('00000000-0000-0000-0000-00000000e003', 'shopper@test.invalid',  NOW()),
 ('00000000-0000-0000-0000-00000000e004', 'stranger@test.invalid', NOW()),
 ('00000000-0000-0000-0000-00000000e005', 'pending@test.invalid',  NOW());

UPDATE profiles SET approval_status = 'approved', display_name = 'Owner'
  WHERE id = '00000000-0000-0000-0000-00000000e001';
UPDATE profiles SET approval_status = 'approved', display_name = 'Planner'
  WHERE id = '00000000-0000-0000-0000-00000000e002';
UPDATE profiles SET approval_status = 'approved', display_name = 'Shopper'
  WHERE id = '00000000-0000-0000-0000-00000000e003';
UPDATE profiles SET approval_status = 'approved', display_name = 'Stranger'
  WHERE id = '00000000-0000-0000-0000-00000000e004';
-- …e005 stays pending on purpose.

INSERT INTO shopping_lists (id, owner_id, name, status) VALUES
 ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000e001', 'Weekly groceries', 'active');

INSERT INTO shopping_list_items (id, list_id, custom_name, quantity, unit) VALUES
 ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-00000000f001', 'Milk', 2, 'L'),
 ('00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-00000000f001', 'Rice', 1, 'kg');

SET ROLE authenticated;

-- ===========================================================
-- The owner
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e001');

-- DEFECT 0 first, because against migration 001 this single query is where
-- everything stopped: the shopping_lists policy subqueried
-- shopping_list_members, whose policy subqueried shopping_lists, and Postgres
-- raised "infinite recursion detected in policy for relation
-- shopping_lists" — to the OWNER, reading their OWN list. If this check ever
-- errors rather than returning a count, the SECURITY DEFINER helpers have
-- been inlined back into the policies and sharing is broken again.
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists WHERE id = '00000000-0000-0000-0000-00000000f001'$q$,
  '1', 'DEFECT 0: reading a list does not recurse through the members policy');

SELECT pg_temp.expect_eq(
  $q$SELECT public.current_user_list_role('00000000-0000-0000-0000-00000000f001')$q$,
  'owner', 'the owner holds the owner role');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$, '1', 'the owner sees their list');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_list_items$q$, '2', 'and its items');

-- ===========================================================
-- A stranger
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e004');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$, '0', 'a stranger sees no list');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_list_items$q$, '0', 'and no items');
SELECT pg_temp.expect_no_rows_changed(
  $q$UPDATE shopping_lists SET name = 'Mine now' WHERE id = '00000000-0000-0000-0000-00000000f001'$q$,
  'a stranger cannot rename the list');
SELECT pg_temp.expect_no_rows_changed(
  $q$DELETE FROM shopping_lists WHERE id = '00000000-0000-0000-0000-00000000f001'$q$,
  'a stranger cannot delete the list');
SELECT pg_temp.expect_denied(
  $q$INSERT INTO shopping_list_items (list_id, custom_name) VALUES ('00000000-0000-0000-0000-00000000f001', 'Sabotage')$q$,
  'a stranger cannot add an item');
SELECT pg_temp.expect_denied(
  $q$SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'stranger@test.invalid', 'planner')$q$,
  'a stranger cannot invite themselves');

-- ===========================================================
-- An unapproved account
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e005');
SELECT pg_temp.expect_eq(
  $q$SELECT COALESCE(public.current_user_list_role('00000000-0000-0000-0000-00000000f001'), 'none')$q$,
  'none', 'DEFECT 4: an unapproved account holds no role');
SELECT pg_temp.expect_denied(
  $q$INSERT INTO shopping_lists (owner_id, name) VALUES ('00000000-0000-0000-0000-00000000e005', 'Pending list')$q$,
  'DEFECT 4: an unapproved account cannot create a list');

-- ===========================================================
-- Inviting
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'PLANNER@Test.Invalid', 'planner');
SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'shopper@test.invalid', 'shopper');

SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_list_members WHERE list_id = '00000000-0000-0000-0000-00000000f001'$q$,
  '2', 'two invitations exist');
SELECT pg_temp.expect_eq(
  $q$SELECT status FROM shopping_list_members WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  'pending', 'an invitation starts pending');
SELECT pg_temp.expect_error(
  $q$SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'nobody@test.invalid', 'shopper')$q$,
  'inviting an address with no account');
SELECT pg_temp.expect_error(
  $q$SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'pending@test.invalid', 'shopper')$q$,
  'inviting an unapproved account');
SELECT pg_temp.expect_error(
  $q$SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'planner@test.invalid', 'owner')$q$,
  'inviting someone as an owner');
SELECT pg_temp.expect_error(
  $q$SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'owner@test.invalid', 'planner')$q$,
  'inviting yourself to your own list');

-- ===========================================================
-- DEFECT 1: a pending invitation grants nothing
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$,
  '0', 'DEFECT 1: a pending invitee cannot read the list');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_list_items$q$,
  '0', 'DEFECT 1: nor its items');
-- But they can see that they were invited, or the invitation is invisible.
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_list_members WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  '1', 'they can see their own pending invitation');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM notifications WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  '1', 'and were notified');

-- ===========================================================
-- DEFECT 2: a member cannot promote themselves
-- ===========================================================

SELECT pg_temp.expect_no_rows_changed(
  $q$UPDATE shopping_list_members SET role = 'owner'
     WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  'DEFECT 2: a member cannot make themselves owner');
SELECT pg_temp.expect_no_rows_changed(
  $q$UPDATE shopping_list_members SET status = 'accepted'
     WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  'DEFECT 2: nor accept by writing the row directly');
SELECT pg_temp.expect_eq(
  $q$SELECT role FROM shopping_list_members WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  'planner', 'the role the owner set still stands');

-- Accepting goes through the function, which changes the status and nothing else.
SELECT public.respond_to_list_invitation('00000000-0000-0000-0000-00000000f001', true);
SELECT pg_temp.expect_eq(
  $q$SELECT status FROM shopping_list_members WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  'accepted', 'a planner can accept their own invitation');
SELECT pg_temp.expect_eq(
  $q$SELECT role FROM shopping_list_members WHERE user_id = '00000000-0000-0000-0000-00000000e002'$q$,
  'planner', 'and accepting did not change their role');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$,
  '1', 'now they can read the list');

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e004');
SELECT pg_temp.expect_denied(
  $q$SELECT public.respond_to_list_invitation('00000000-0000-0000-0000-00000000f001', true)$q$,
  'someone with no invitation cannot accept one');

-- ===========================================================
-- A planner plans
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
INSERT INTO shopping_list_items (list_id, custom_name, quantity, unit)
VALUES ('00000000-0000-0000-0000-00000000f001', 'Dates', 1, 'kg');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_list_items$q$, '3', 'a planner can add an item');
UPDATE shopping_list_items SET quantity = 3 WHERE id = '00000000-0000-0000-0000-00000000a001';
SELECT pg_temp.expect_eq(
  $q$SELECT quantity::text FROM shopping_list_items WHERE id = '00000000-0000-0000-0000-00000000a001'$q$,
  '3.000', 'and change a quantity');
SELECT pg_temp.expect_no_rows_changed(
  $q$UPDATE shopping_lists SET name = 'Renamed by planner' WHERE id = '00000000-0000-0000-0000-00000000f001'$q$,
  'but not rename the list');
SELECT pg_temp.expect_denied(
  $q$SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'stranger@test.invalid', 'shopper')$q$,
  'and not invite anyone');

-- ===========================================================
-- DEFECT 3: a shopper reports, and does not re-plan
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
SELECT public.respond_to_list_invitation('00000000-0000-0000-0000-00000000f001', true);
SELECT pg_temp.expect_eq(
  $q$SELECT public.current_user_list_role('00000000-0000-0000-0000-00000000f001')$q$,
  'shopper', 'the shopper holds the shopper role');

UPDATE shopping_list_items
SET status = 'purchased', purchased_quantity = 3, actual_price = 1.250, shopper_notes = 'last three on the shelf'
WHERE id = '00000000-0000-0000-0000-00000000a001';
SELECT pg_temp.expect_eq(
  $q$SELECT status FROM shopping_list_items WHERE id = '00000000-0000-0000-0000-00000000a001'$q$,
  'purchased', 'a shopper can mark an item bought');

SELECT pg_temp.expect_denied(
  $q$UPDATE shopping_list_items SET quantity = 99 WHERE id = '00000000-0000-0000-0000-00000000a002'$q$,
  'DEFECT 3: a shopper cannot change a quantity');
SELECT pg_temp.expect_denied(
  $q$UPDATE shopping_list_items SET custom_name = 'Caviar' WHERE id = '00000000-0000-0000-0000-00000000a002'$q$,
  'DEFECT 3: nor rename an item');
SELECT pg_temp.expect_denied(
  $q$UPDATE shopping_list_items SET max_price = 999 WHERE id = '00000000-0000-0000-0000-00000000a002'$q$,
  'DEFECT 3: nor raise a price limit');
SELECT pg_temp.expect_denied(
  $q$INSERT INTO shopping_list_items (list_id, custom_name) VALUES ('00000000-0000-0000-0000-00000000f001', 'Sweets')$q$,
  'DEFECT 3: nor add an item');
SELECT pg_temp.expect_no_rows_changed(
  $q$DELETE FROM shopping_list_items WHERE id = '00000000-0000-0000-0000-00000000a002'$q$,
  'DEFECT 3: nor delete one');
SELECT pg_temp.expect_eq(
  $q$SELECT custom_name FROM shopping_list_items WHERE id = '00000000-0000-0000-0000-00000000a002'$q$,
  'Rice', 'the plan is intact');

-- ===========================================================
-- DEFECT 5: a list cannot be moved to another account
-- ===========================================================

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
SELECT pg_temp.expect_no_rows_changed(
  $q$UPDATE shopping_lists SET owner_id = '00000000-0000-0000-0000-00000000e004'
     WHERE id = '00000000-0000-0000-0000-00000000f001'$q$,
  'DEFECT 5: the owner cannot reassign the list to someone else');
SELECT pg_temp.expect_eq(
  $q$SELECT owner_id::text FROM shopping_lists WHERE id = '00000000-0000-0000-0000-00000000f001'$q$,
  '00000000-0000-0000-0000-00000000e001', 'it still belongs to its owner');

-- ===========================================================
-- Revocation takes effect on the next query
-- ===========================================================

-- The owner downgrades the planner's membership to rejected.
UPDATE shopping_list_members SET status = 'rejected'
WHERE list_id = '00000000-0000-0000-0000-00000000f001'
  AND user_id = '00000000-0000-0000-0000-00000000e002';

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$,
  '0', 'a revoked member stops seeing the list at once');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_list_items$q$,
  '0', 'and its items');
SELECT pg_temp.expect_denied(
  $q$INSERT INTO shopping_list_items (list_id, custom_name) VALUES ('00000000-0000-0000-0000-00000000f001', 'After revocation')$q$,
  'and cannot write to it');

-- Removing the row entirely revokes too.
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
DELETE FROM shopping_list_members
WHERE list_id = '00000000-0000-0000-0000-00000000f001'
  AND user_id = '00000000-0000-0000-0000-00000000e003';

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$,
  '0', 'a removed member stops seeing the list');
-- An UPDATE whose row RLS hides matches nothing rather than raising, so the
-- assertion is "changed nothing", not "was refused". The protection is the
-- same; only the way it surfaces differs.
SELECT pg_temp.expect_no_rows_changed(
  $q$UPDATE shopping_list_items SET status = 'purchased' WHERE id = '00000000-0000-0000-0000-00000000a002'$q$,
  'and cannot record a purchase');

-- A member may leave of their own accord.
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'shopper@test.invalid', 'shopper');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
SELECT public.respond_to_list_invitation('00000000-0000-0000-0000-00000000f001', true);
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$, '1', 'a re-invited member can accept again');
DELETE FROM shopping_list_members WHERE user_id = '00000000-0000-0000-0000-00000000e003';
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$, '0', 'and can leave the list themselves');

-- Declining is recorded and tells the owner.
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
SELECT public.invite_list_member('00000000-0000-0000-0000-00000000f001', 'shopper@test.invalid', 'shopper');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
SELECT public.respond_to_list_invitation('00000000-0000-0000-0000-00000000f001', false);
SELECT pg_temp.expect_eq(
  $q$SELECT status FROM shopping_list_members WHERE user_id = '00000000-0000-0000-0000-00000000e003'$q$,
  'rejected', 'declining is recorded');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM shopping_lists$q$, '0', 'and grants nothing');

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM notifications
     WHERE user_id = '00000000-0000-0000-0000-00000000e001' AND type = 'list_rejected'$q$,
  '1', 'the owner is told it was declined');

RESET ROLE;
DO $$ BEGIN RAISE NOTICE 'ALL LIST ACCESS CHECKS COMPLETED'; END $$;
