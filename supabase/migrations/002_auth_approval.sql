-- ===========================================
-- 002: Confirmed-email + admin-approved access
-- ===========================================
-- Recovery: this migration only adds columns, helper functions, and policies.
-- To roll back, drop the policies/functions/trigger created below and restore
-- the 001 profiles_select_authenticated policy. Data columns can be dropped
-- after the rollback without touching existing profile rows.
--
-- Email confirmation is enforced by Supabase Auth settings (Auth > Providers >
-- Email > Confirm email = on). Client code also checks auth.users.email_confirmed_at,
-- but the database checks below only trust approval_status, role and is_active.

BEGIN;

-- 1. Approval columns -------------------------------------------------------
-- Existing rows are backfilled to 'pending' so no account gains access by
-- migration. The owner bootstraps the first admin with supabase/admin_bootstrap.sql.
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_profiles_approval_status ON profiles(approval_status);

-- 2. Helper functions (SECURITY DEFINER avoids RLS recursion on profiles) --
CREATE OR REPLACE FUNCTION public.current_user_is_approved()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.approval_status = 'approved' AND p.is_active
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_is_approved_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
      AND p.approval_status = 'approved'
      AND p.is_active
  );
$$;

REVOKE ALL ON FUNCTION public.current_user_is_approved() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_user_is_approved_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_is_approved() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_is_approved_admin() TO authenticated;

-- 3. Protect privileged profile fields from self-escalation -----------------
-- A user may edit display_name/username/avatar_url on their own row. Changing
-- email, role, is_active, approval fields requires an approved administrator.
-- Privileged SQL (SQL editor as postgres, or service_role) is allowed.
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
         OR current_setting('request.jwt.claim.role', true) = 'service_role' THEN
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

DROP TRIGGER IF EXISTS trigger_profiles_protect_privileged ON profiles;
CREATE TRIGGER trigger_profiles_protect_privileged
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileged_fields();

-- 4. Profile read policies: own row always, approved peers only, admins all -
DROP POLICY IF EXISTS "profiles_select_authenticated" ON profiles;

CREATE POLICY "profiles_select_own"
ON profiles FOR SELECT
TO authenticated
USING (id = auth.uid());

CREATE POLICY "profiles_select_approved_peers"
ON profiles FOR SELECT
TO authenticated
USING (approval_status = 'approved' AND is_active AND public.current_user_is_approved());

CREATE POLICY "profiles_select_admin"
ON profiles FOR SELECT
TO authenticated
USING (public.current_user_is_approved_admin());

-- Existing self-update policy (profiles_update_own) stays; the trigger above
-- blocks privileged column changes. Self-insert is no longer used by the app.
-- Signup creates the row through handle_new_user, which defaults to 'pending'.

-- 5. Admin approval RPC ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_profile_approval(p_target UUID, p_status TEXT)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.profiles;
BEGIN
  IF NOT public.current_user_is_approved_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid approval status';
  END IF;
  IF p_target = auth.uid() THEN
    RAISE EXCEPTION 'Administrators cannot change their own approval status' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
  SET approval_status = p_status,
      approved_by = CASE WHEN p_status = 'approved' THEN auth.uid() ELSE NULL END,
      approved_at = CASE WHEN p_status = 'approved' THEN NOW() ELSE NULL END
  WHERE id = p_target
  RETURNING * INTO r;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;
  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_profile_approval(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_profile_approval(UUID, TEXT) TO authenticated;

-- 6. Signup handler: explicit defaults, never metadata-driven privilege -----
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, username, role, is_active, approval_status)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'display_name', ''), split_part(NEW.email, '@', 1)),
    NULLIF(NEW.raw_user_meta_data->>'username', ''),
    'user',
    true,
    'pending'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

COMMIT;
