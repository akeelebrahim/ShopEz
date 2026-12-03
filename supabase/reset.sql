-- ============================================================
-- FULL DATABASE RESET
-- Run this in the Supabase SQL Editor to wipe everything and
-- start over. Safe to run multiple times (idempotent).
--
-- HOW TO USE:
--   1) Run THIS file first           (supabase/reset.sql)
--   2) Then run the schema migration (supabase/migrations/001_initial_schema.sql)
--   3) Then run the seed data        (supabase/seed.sql)
--
-- NOTE: This does NOT delete your auth users (sign-in accounts).
-- To delete those too, use Dashboard -> Authentication -> Users -> Delete.
-- ============================================================

-- Drop all application tables (CASCADE removes views/functions depending on them)
DROP TABLE IF EXISTS
  public.item_activity_logs,
  public.item_price_snapshots,
  public.shopping_list_items,
  public.shopping_list_members,
  public.shopping_lists,
  public.scraping_logs,
  public.scraping_jobs,
  public.price_history,
  public.source_products,
  public.product_sources,
  public.product_variants,
  public.products,
  public.product_categories,
  public.notifications,
  public.profiles
CASCADE;

-- Drop helper functions so the schema script can recreate them cleanly
DROP FUNCTION IF EXISTS public.update_updated_at() CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.calculate_list_totals(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.get_lowest_price(UUID, UUID) CASCADE;

-- Clean up any leftover storage buckets used by the app
DELETE FROM storage.objects WHERE bucket_id IN ('product-images', 'avatars');
DELETE FROM storage.buckets  WHERE id          IN ('product-images', 'avatars');

-- Verify: should return an empty list (only Postgres internals remain)
SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
