-- ===========================================
-- 006: Notifications a user cannot forge, and totals they cannot read
-- ===========================================
--
-- Requires migration 005, whose `can_view_list` helper is used below.
--
-- Two holes left by 001, both found while wiring the real notifications and
-- list screens:
--
--  DEFECT A  `notifications_update_own` has a USING clause and no WITH CHECK.
--            USING only decides WHICH rows a statement may touch; it says
--            nothing about what they may become. So a signed-in user could
--            update their own notification and rewrite its title, message,
--            type or data — or hand it to another user by changing user_id.
--            The screen only ever marks one read, so the policy is narrowed
--            to exactly that, by a trigger, because RLS cannot restrict
--            columns.
--
--  DEFECT B  `calculate_list_totals` is SECURITY DEFINER with no
--            authorization check and EXECUTE granted to PUBLIC by default.
--            Any signed-in user could pass any list id and read back its item
--            count, purchased count and totals — a list they have no access
--            to. The function now refuses a list the caller cannot view.
--
-- Neither defect needs a data change. Both are policy and function
-- definitions, so this migration is safe to re-run and changes no rows.

-- ===========================================
-- DEFECT A: a notification may only be marked read
-- ===========================================

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;

CREATE POLICY "notifications_update_own"
ON public.notifications FOR UPDATE
TO authenticated
USING (user_id = auth.uid())
-- The row must still belong to the caller afterwards. Without this a user
-- could move their notification to somebody else's inbox.
WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.protect_notification_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- The service role writes notifications and is not subject to this.
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.message IS DISTINCT FROM OLD.message
     OR NEW.data IS DISTINCT FROM OLD.data
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a notification can only be marked read or unread'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_notification_fields ON public.notifications;
CREATE TRIGGER protect_notification_fields
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.protect_notification_fields();

-- A user never creates or deletes their own notifications. There is no INSERT
-- or DELETE policy, so both are already refused; this states it for a reader.
REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM authenticated, anon;
GRANT SELECT ON public.notifications TO authenticated;
-- Column-level UPDATE, so touching any other column is a permission error
-- rather than only a trigger error. The trigger still stands, because a
-- column grant cannot express "unchanged".
GRANT UPDATE (is_read) ON public.notifications TO authenticated;

-- ===========================================
-- DEFECT B: totals follow the same access rule as the list
-- ===========================================

CREATE OR REPLACE FUNCTION public.calculate_list_totals(p_list_id UUID)
RETURNS TABLE(
  estimated_total NUMERIC,
  actual_total NUMERIC,
  item_count INTEGER,
  purchased_count INTEGER,
  unavailable_count INTEGER
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- SECURITY DEFINER bypasses RLS, so the check that RLS would have made has
  -- to be made here instead.
  IF NOT public.can_view_list(p_list_id) THEN
    RAISE EXCEPTION 'you do not have access to that list'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(SUM(ips.estimated_price * sli.quantity), 0)::NUMERIC,
    COALESCE(SUM(sli.actual_price * COALESCE(sli.purchased_quantity, sli.quantity)), 0)::NUMERIC,
    COUNT(*)::INTEGER,
    COUNT(*) FILTER (WHERE sli.status = 'purchased')::INTEGER,
    COUNT(*) FILTER (WHERE sli.status = 'unavailable')::INTEGER
  FROM public.shopping_list_items sli
  LEFT JOIN public.item_price_snapshots ips ON ips.item_id = sli.id
  WHERE sli.list_id = p_list_id;
END;
$$;
