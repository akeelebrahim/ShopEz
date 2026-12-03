-- ===========================================================
-- FIRST-ADMIN BOOTSTRAP (manual, not a migration)
-- ===========================================================
-- Run once by the project owner in the SQL editor of the VERIFIED development
-- Supabase project, after the owner has signed up and confirmed the email.
-- Replace the placeholder before running. Never commit a real address here.
-- Run as the SQL editor role (postgres); the protect trigger allows that role.
--
-- Do not run reset_and_seed.sql for this step.

UPDATE public.profiles
SET role = 'admin',
    approval_status = 'approved',
    approved_at = NOW(),
    is_active = true
WHERE email = 'REPLACE_WITH_OWNER_EMAIL'
  AND id IN (SELECT id FROM auth.users WHERE email_confirmed_at IS NOT NULL);

-- Verify exactly one row changed before continuing.
