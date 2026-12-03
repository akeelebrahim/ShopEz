-- ===========================================================
-- 005: List, membership and item access, corrected
-- ===========================================================
--
-- Migration 001 created the sharing tables and policies. Testing them against
-- the requirements found six real defects, and this migration fixes them
-- before any screen is built on top. Each is listed with what it allowed,
-- because the policy text alone does not make the hole obvious.
--
-- 0. THE LIST POLICIES RECURSED, SO NOTHING WORKED AT ALL.
--    shopping_lists_select_members subqueried shopping_list_members, and that
--    table's own list_members_select policy subqueried shopping_lists. Reading
--    a list therefore evaluated a policy that evaluated a policy that
--    evaluated the first one. Postgres stops this with
--
--      ERROR: infinite recursion detected in policy for relation "shopping_lists"
--
--    which an OWNER got when reading their OWN list. Reproduced against
--    migration 001 alone, with nothing else applied. So sharing has never
--    worked in this project, and could not have: every list screen reads
--    src/lib/mock-data.ts, which is the symptom rather than the cause.
--    Fixed by consulting membership through the SECURITY DEFINER helpers
--    below, which do not re-enter the policies.
--
-- 1. A PENDING OR REJECTED INVITEE COULD READ THE LIST.
--    shopping_lists_select_members matched any row in shopping_list_members
--    for the caller, with no status test. So the moment an owner invited
--    someone, that person could read the list, and setting their membership
--    to 'rejected' did not take it away again. Access is supposed to follow
--    ownership and ACCEPTED membership, and revocation is supposed to affect
--    subsequent queries.
--
-- 2. A MEMBER COULD PROMOTE THEMSELVES.
--    list_members_update allowed a user to update their own row when their
--    role was 'shopper', and had no WITH CHECK. USING decides which rows may
--    be updated; only WITH CHECK decides what they may be changed to. So a
--    shopper could set their own role to 'planner', or to 'owner'. The same
--    policy also made accepting an invitation impossible for anyone invited
--    as a planner, since the test required role = 'shopper'.
--
-- 3. A SHOPPER COULD REWRITE THE PLAN.
--    list_items_update was commented "Shoppers can update purchase status"
--    but allowed any accepted member to update any column: the item's name,
--    quantity, maximum price, notes. RLS cannot restrict columns, so the
--    comment could not have been true. A trigger does it instead.
--
-- 4. NONE OF IT REQUIRED APPROVAL.
--    The list policies predate migration 002 and ask only for an
--    authenticated session. A confirmed but unapproved or rejected account
--    could create lists and invite people. Approval is supposed to gate
--    protected access, not only the admin screens.
--
-- 5. AN OWNER COULD HAND A LIST TO SOMEONE ELSE.
--    shopping_lists_update_owner had no WITH CHECK either, so owner_id could
--    be set to another user, moving the list into their account.
--
-- The access tests live in supabase/tests/005_list_access.sql.
--
-- Nothing here drops a table or a row. The 001 policies are replaced because
-- a policy is permissive: leaving the old one in place would keep granting
-- what it granted, and a tightened policy beside it would have no effect.

-- ===========================================================
-- 1. Who holds what role on a list
-- ===========================================================
--
-- These are SECURITY DEFINER so that a policy on shopping_lists may consult
-- shopping_list_members without re-entering that table's own policy, which
-- is how RLS recursion happens. They are also the single place the rules
-- live, so a screen cannot disagree with the database about them.

/**
 * The caller's effective role on a list, or NULL if they have none.
 *
 * Ownership outranks membership, and only ACCEPTED membership counts. A
 * pending invitation grants nothing; a rejected or removed one takes
 * everything away on the next query.
 */
CREATE OR REPLACE FUNCTION public.current_user_list_role(p_list UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN NOT public.current_user_is_approved() THEN NULL
    WHEN EXISTS (
      SELECT 1 FROM public.shopping_lists l
      WHERE l.id = p_list AND l.owner_id = auth.uid()
    ) THEN 'owner'
    ELSE (
      SELECT m.role FROM public.shopping_list_members m
      WHERE m.list_id = p_list
        AND m.user_id = auth.uid()
        AND m.status = 'accepted'
      LIMIT 1
    )
  END;
$$;

-- Each of these returns TRUE or FALSE and NEVER NULL, and that is not
-- cosmetic. current_user_list_role is NULL for someone with no role, so
-- `role = 'owner'` is NULL rather than false, and in PL/pgSQL
-- `IF NOT <NULL> THEN` does not fire — a guard written that way lets the
-- person it was meant to stop walk straight through. The tests caught
-- exactly that: a stranger got past the ownership check in
-- invite_list_member. An RLS policy treats a NULL USING as false and so
-- would have been safe, which is what made it easy to miss.

/** Owners and accepted members of any role. */
CREATE OR REPLACE FUNCTION public.can_view_list(p_list UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.current_user_list_role(p_list) IS NOT NULL;
$$;

/** Owners and accepted planners: the people who decide what is on the list. */
CREATE OR REPLACE FUNCTION public.can_plan_list(p_list UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.current_user_list_role(p_list) IN ('owner', 'planner'), false);
$$;

/** Only the owner: sharing, deleting, and anything that changes who may act. */
CREATE OR REPLACE FUNCTION public.is_list_owner(p_list UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.current_user_list_role(p_list) = 'owner', false);
$$;

REVOKE ALL ON FUNCTION public.current_user_list_role(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_list(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_plan_list(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_list_owner(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_list_role(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_list(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_plan_list(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_list_owner(UUID) TO authenticated;

-- ===========================================================
-- 2. Lists
-- ===========================================================

DROP POLICY IF EXISTS "shopping_lists_select_members" ON public.shopping_lists;
CREATE POLICY "shopping_lists_select_members"
ON public.shopping_lists FOR SELECT TO authenticated
USING (public.can_view_list(id));

DROP POLICY IF EXISTS "shopping_lists_insert_owner" ON public.shopping_lists;
CREATE POLICY "shopping_lists_insert_owner"
ON public.shopping_lists FOR INSERT TO authenticated
WITH CHECK (owner_id = auth.uid() AND public.current_user_is_approved());

DROP POLICY IF EXISTS "shopping_lists_update_owner" ON public.shopping_lists;
CREATE POLICY "shopping_lists_update_owner"
ON public.shopping_lists FOR UPDATE TO authenticated
USING (public.is_list_owner(id))
-- WITH CHECK is what stops the row being moved to another account. Without
-- it, USING only decides which rows may be touched, not what they become.
WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "shopping_lists_delete_owner" ON public.shopping_lists;
CREATE POLICY "shopping_lists_delete_owner"
ON public.shopping_lists FOR DELETE TO authenticated
USING (public.is_list_owner(id));

-- ===========================================================
-- 3. Membership
-- ===========================================================

DROP POLICY IF EXISTS "list_members_select" ON public.shopping_list_members;
CREATE POLICY "list_members_select"
ON public.shopping_list_members FOR SELECT TO authenticated
-- A person always sees their own membership row, including a pending
-- invitation: that is how an invitation is shown to them at all. Seeing the
-- invitation is not the same as seeing the list.
USING (
  public.current_user_is_approved()
  AND (user_id = auth.uid() OR public.is_list_owner(list_id))
);

DROP POLICY IF EXISTS "list_members_insert_owner" ON public.shopping_list_members;
CREATE POLICY "list_members_insert_owner"
ON public.shopping_list_members FOR INSERT TO authenticated
WITH CHECK (public.is_list_owner(list_id));

-- Only the owner may change a membership row directly, and never into an
-- ownership claim. A member responds to their own invitation through
-- respond_to_list_invitation below, which can change the status and nothing
-- else; the old policy let them change their own role instead.
DROP POLICY IF EXISTS "list_members_update" ON public.shopping_list_members;
CREATE POLICY "list_members_update_owner"
ON public.shopping_list_members FOR UPDATE TO authenticated
USING (public.is_list_owner(list_id))
WITH CHECK (public.is_list_owner(list_id) AND role IN ('planner', 'shopper'));

DROP POLICY IF EXISTS "list_members_delete_owner" ON public.shopping_list_members;
CREATE POLICY "list_members_delete_owner"
ON public.shopping_list_members FOR DELETE TO authenticated
-- The owner removes a member; a member removes themselves, which is them
-- leaving the list.
USING (
  public.current_user_is_approved()
  AND (public.is_list_owner(list_id) OR user_id = auth.uid())
);

/**
 * Accepts or declines an invitation addressed to the caller.
 *
 * This exists because the only safe self-update is a status change, and RLS
 * cannot express "this column only". Whatever role the invitation carries is
 * left exactly as the owner set it.
 */
CREATE OR REPLACE FUNCTION public.respond_to_list_invitation(p_list UUID, p_accept BOOLEAN)
RETURNS public.shopping_list_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.shopping_list_members;
BEGIN
  IF NOT public.current_user_is_approved() THEN
    RAISE EXCEPTION 'Your account is not approved' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_member
  FROM public.shopping_list_members
  WHERE list_id = p_list AND user_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You have no invitation to this list' USING ERRCODE = '42501';
  END IF;
  IF v_member.status = 'accepted' AND p_accept THEN
    RETURN v_member;
  END IF;

  UPDATE public.shopping_list_members
  SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END,
      accepted_at = CASE WHEN p_accept THEN NOW() ELSE NULL END
  WHERE id = v_member.id
  RETURNING * INTO v_member;

  -- Tell the owner. Written here rather than by the client so that declining
  -- cannot be done silently.
  INSERT INTO public.notifications (user_id, type, title, message, data)
  SELECT l.owner_id,
         CASE WHEN p_accept THEN 'list_accepted' ELSE 'list_rejected' END,
         CASE WHEN p_accept THEN 'Invitation accepted' ELSE 'Invitation declined' END,
         COALESCE(p.display_name, p.email) ||
           CASE WHEN p_accept THEN ' accepted your invitation to ' ELSE ' declined your invitation to ' END ||
           l.name,
         jsonb_build_object('list_id', l.id)
  FROM public.shopping_lists l
  JOIN public.profiles p ON p.id = auth.uid()
  WHERE l.id = p_list AND l.owner_id <> auth.uid();

  RETURN v_member;
END;
$$;

REVOKE ALL ON FUNCTION public.respond_to_list_invitation(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_list_invitation(UUID, BOOLEAN) TO authenticated;

/**
 * Invites someone to a list by email address.
 *
 * The owner needs to turn an email into a user, and the profiles policies
 * deliberately do not expose a general search. This narrow function does it
 * for approved accounts only, and only for a list the caller owns.
 *
 * It does reveal whether an email has an approved account here, to someone
 * who owns a list. That is inherent to inviting by email, and the narrower
 * alternative — an invitation token sent out of band — needs email delivery
 * the project does not have yet.
 */
CREATE OR REPLACE FUNCTION public.invite_list_member(p_list UUID, p_email TEXT, p_role TEXT DEFAULT 'shopper')
RETURNS public.shopping_list_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target UUID;
  v_member public.shopping_list_members;
  v_list_name TEXT;
BEGIN
  IF NOT public.is_list_owner(p_list) THEN
    RAISE EXCEPTION 'Only the list owner may invite people' USING ERRCODE = '42501';
  END IF;
  IF p_role NOT IN ('planner', 'shopper') THEN
    -- 'owner' is not an invitable role: a list has exactly one owner, in
    -- shopping_lists.owner_id.
    RAISE EXCEPTION 'A member may be invited as a planner or a shopper' USING ERRCODE = '22023';
  END IF;

  -- Matched case-insensitively and trimmed, because an owner types this by
  -- hand. Only an approved, active account can be invited: inviting someone
  -- who cannot sign in would create a membership that never resolves.
  SELECT p.id INTO v_target
  FROM public.profiles p
  WHERE lower(p.email) = lower(btrim(p_email))
    AND p.approval_status = 'approved'
    AND p.is_active;

  IF v_target IS NULL THEN
    RAISE EXCEPTION 'No approved account has that email address' USING ERRCODE = '23503';
  END IF;

  SELECT l.name INTO v_list_name FROM public.shopping_lists l WHERE l.id = p_list;

  IF v_target = auth.uid() THEN
    RAISE EXCEPTION 'You already own this list' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.shopping_list_members (list_id, user_id, role, assigned_by, status)
  VALUES (p_list, v_target, p_role, auth.uid(), 'pending')
  ON CONFLICT (list_id, user_id) DO UPDATE
    -- Re-inviting someone who declined, or changing their role, starts the
    -- invitation again rather than silently granting access.
    SET role = EXCLUDED.role,
        assigned_by = EXCLUDED.assigned_by,
        status = 'pending',
        accepted_at = NULL
  RETURNING * INTO v_member;

  INSERT INTO public.notifications (user_id, type, title, message, data)
  VALUES (
    v_target,
    'list_assigned',
    'You were invited to a shopping list',
    'You were invited to ' || COALESCE(v_list_name, 'a shopping list') || ' as a ' || p_role || '.',
    jsonb_build_object('list_id', p_list)
  );

  RETURN v_member;
END;
$$;

REVOKE ALL ON FUNCTION public.invite_list_member(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_list_member(UUID, TEXT, TEXT) TO authenticated;

-- ===========================================================
-- 4. Items
-- ===========================================================

DROP POLICY IF EXISTS "list_items_select" ON public.shopping_list_items;
CREATE POLICY "list_items_select"
ON public.shopping_list_items FOR SELECT TO authenticated
USING (public.can_view_list(list_id));

DROP POLICY IF EXISTS "list_items_insert_planner" ON public.shopping_list_items;
CREATE POLICY "list_items_insert_planner"
ON public.shopping_list_items FOR INSERT TO authenticated
WITH CHECK (public.can_plan_list(list_id));

-- Any accepted member may update an item, because a shopper has to be able
-- to mark things bought. WHICH COLUMNS they may change is enforced by the
-- trigger below, since a policy cannot express it.
DROP POLICY IF EXISTS "list_items_update" ON public.shopping_list_items;
CREATE POLICY "list_items_update_members"
ON public.shopping_list_items FOR UPDATE TO authenticated
USING (public.can_view_list(list_id))
-- Stops an item being moved into a different list by changing list_id.
WITH CHECK (public.can_view_list(list_id));

DROP POLICY IF EXISTS "list_items_delete_planner" ON public.shopping_list_items;
CREATE POLICY "list_items_delete_planner"
ON public.shopping_list_items FOR DELETE TO authenticated
USING (public.can_plan_list(list_id));

/**
 * Keeps a shopper to the shopper's columns.
 *
 * A shopper reports what happened in the shop: what they bought, what it
 * cost, what they substituted. They do not decide what is on the list. The
 * policy above cannot draw that line, because RLS grants or refuses a whole
 * row, so it is drawn here.
 *
 * The owner and planners are unaffected.
 */
CREATE OR REPLACE FUNCTION public.protect_list_item_plan_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- A privileged server session (the worker, the SQL editor) is not a shopper.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.can_plan_list(NEW.list_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.list_id IS DISTINCT FROM OLD.list_id
     OR NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.variant_id IS DISTINCT FROM OLD.variant_id
     OR NEW.custom_name IS DISTINCT FROM OLD.custom_name
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit IS DISTINCT FROM OLD.unit
     OR NEW.preferred_source_id IS DISTINCT FROM OLD.preferred_source_id
     OR NEW.preferred_brand IS DISTINCT FROM OLD.preferred_brand
     OR NEW.max_price IS DISTINCT FROM OLD.max_price
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.sort_order IS DISTINCT FROM OLD.sort_order
     OR NEW.category_sort IS DISTINCT FROM OLD.category_sort
  THEN
    RAISE EXCEPTION 'A shopper may record what was bought, not change the list'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_list_item_plan_fields ON public.shopping_list_items;
CREATE TRIGGER protect_list_item_plan_fields
  BEFORE UPDATE ON public.shopping_list_items
  FOR EACH ROW EXECUTE FUNCTION public.protect_list_item_plan_fields();

-- ===========================================================
-- 5. Snapshots and activity
-- ===========================================================

DROP POLICY IF EXISTS "price_snapshots_select" ON public.item_price_snapshots;
CREATE POLICY "price_snapshots_select"
ON public.item_price_snapshots FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.shopping_list_items i
  WHERE i.id = item_id AND public.can_view_list(i.list_id)
));

DROP POLICY IF EXISTS "price_snapshots_insert" ON public.item_price_snapshots;
CREATE POLICY "price_snapshots_insert"
ON public.item_price_snapshots FOR INSERT TO authenticated
-- A planner adding an item records the price it was added at, so this is not
-- the owner's alone, as 001 had it.
WITH CHECK (EXISTS (
  SELECT 1 FROM public.shopping_list_items i
  WHERE i.id = item_id AND public.can_plan_list(i.list_id)
));

DROP POLICY IF EXISTS "activity_logs_select" ON public.item_activity_logs;
CREATE POLICY "activity_logs_select"
ON public.item_activity_logs FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.shopping_list_items i
  WHERE i.id = item_id AND public.can_view_list(i.list_id)
));

-- An activity row is a record of what someone did, so it is written as
-- themselves and never rewritten. 001 had no insert policy at all, which
-- meant the log could not be written by anyone.
DROP POLICY IF EXISTS "activity_logs_insert" ON public.item_activity_logs;
CREATE POLICY "activity_logs_insert"
ON public.item_activity_logs FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.shopping_list_items i
    WHERE i.id = item_id AND public.can_view_list(i.list_id)
  )
);

COMMENT ON FUNCTION public.current_user_list_role(UUID) IS
  'The caller''s role on a list: owner, planner, shopper, or NULL. Only accepted membership counts, so a pending invitation grants nothing and a revoked one stops granting immediately.';
