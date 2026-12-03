-- ===========================================
-- 007: Recognise the service role on a real Supabase project
-- ===========================================
--
-- Requires 002, 003 and 006.
--
-- DEFECT  Migrations 002, 003 and 006 decide "is this the server?" by reading
--         the per-claim setting `request.jwt.claim.role`. PostgREST on a real
--         Supabase project does not set that one: it sets the single JSON
--         setting `request.jwt.claims`. (Supabase's own auth.uid() reads the
--         JSON form as a fallback for exactly this reason.) So on the live
--         project the role came back empty, the check fell through to
--         `session_user IN ('postgres','supabase_admin')`, which is
--         `authenticator` for every API request, and the real service-role key
--         was refused with "Only the server may reclaim jobs".
--
--         Every local test passed because each one set the per-claim setting
--         itself, so the tests exercised a path production never takes.
--
-- FIX     One helper, `public.jwt_role()`, reads the role from either setting.
--         The three checks use it. It reads a setting PostgREST fills from the
--         verified JWT, exactly as the per-claim one was, so it grants nothing
--         a caller could set for themselves over the API.
--
-- Safe to re-run. Changes function definitions only, no rows.

CREATE OR REPLACE FUNCTION public.jwt_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', ''),
    ''
  );
$$;

-- 003: the check the worker's RPCs rely on.
CREATE OR REPLACE FUNCTION public.is_privileged_server_session()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE public.jwt_role()
    WHEN 'service_role' THEN true
    WHEN '' THEN session_user IN ('postgres', 'supabase_admin')
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.is_privileged_server_session() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_privileged_server_session() TO authenticated;

-- 002: privileged profile changes by the service role.
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role)
     OR (NEW.is_active IS DISTINCT FROM OLD.is_active)
     OR (NEW.approval_status IS DISTINCT FROM OLD.approval_status)
     OR (NEW.approved_by IS DISTINCT FROM OLD.approved_by)
     OR (NEW.approved_at IS DISTINCT FROM OLD.approved_at)
     OR (NEW.email IS DISTINCT FROM OLD.email)
     OR (NEW.id IS DISTINCT FROM OLD.id)
  THEN
    IF auth.uid() IS NULL THEN
      IF session_user IN ('postgres', 'supabase_admin')
         OR public.jwt_role() = 'service_role' THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Privileged profile change requires a privileged session'
        USING ERRCODE = '42501';
    END IF;
    IF NOT public.current_user_is_approved_admin() THEN
      RAISE EXCEPTION 'Only an approved administrator may change privileged profile fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 006: the service role writes and corrects notifications.
CREATE OR REPLACE FUNCTION public.protect_notification_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.jwt_role() = 'service_role' THEN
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
