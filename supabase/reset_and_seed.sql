-- RUN THIS FIRST: wipes all app tables
DROP TABLE IF EXISTS public.item_activity_logs, public.item_price_snapshots, public.shopping_list_items, public.shopping_list_members, public.shopping_lists, public.scraping_logs, public.scraping_jobs, public.price_history, public.source_products, public.product_sources, public.product_variants, public.products, public.product_categories, public.notifications, public.profiles CASCADE;
DROP FUNCTION IF EXISTS public.update_updated_at() CASCADE; DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE; DROP FUNCTION IF EXISTS public.calculate_list_totals(UUID) CASCADE; DROP FUNCTION IF EXISTS public.get_lowest_price(UUID, UUID) CASCADE;

-- ===========================================
-- Smart Shopping Bahrain - Database Schema
-- Version: 1.0.0
-- Description: Complete database schema with RLS policies
-- ===========================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ===========================================
-- SECTION 1: USER MANAGEMENT
-- ===========================================

-- Profiles table (extends auth.users)
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  username TEXT UNIQUE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_profiles_email ON profiles(email);
CREATE INDEX idx_profiles_username ON profiles(username);
CREATE INDEX idx_profiles_role ON profiles(role);

-- Notifications table
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'list_assigned', 'list_accepted', 'list_rejected',
    'item_purchased', 'item_unavailable', 'list_completed',
    'price_drop', 'system'
  )),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  data JSONB DEFAULT '{}',
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
CREATE INDEX idx_notifications_type ON notifications(type);

-- ===========================================
-- SECTION 2: PRODUCT CATALOGUE
-- ===========================================

-- Product categories (hierarchical)
CREATE TABLE product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  name_ar TEXT,
  slug TEXT NOT NULL UNIQUE,
  parent_id UUID REFERENCES product_categories(id) ON DELETE SET NULL,
  icon TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_categories_parent ON product_categories(parent_id);
CREATE INDEX idx_categories_slug ON product_categories(slug);
CREATE INDEX idx_categories_sort ON product_categories(sort_order);

-- Products (Canonical - represents a unique product identity)
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  name_ar TEXT,
  brand TEXT,
  category_id UUID REFERENCES product_categories(id) ON DELETE SET NULL,
  description TEXT,
  description_ar TEXT,
  base_image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Full-text search index for products
CREATE INDEX idx_products_name_search ON products USING gin(
  to_tsvector('english', coalesce(name, '') || ' ' || coalesce(brand, ''))
);
CREATE INDEX idx_products_brand ON products(brand);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_active ON products(is_active) WHERE is_active = true;

-- Product variants (size, flavor, etc.)
CREATE TABLE product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  size_weight TEXT,
  color_flavor TEXT,
  barcode TEXT,
  sku TEXT,
  additional_attributes JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_variants_product ON product_variants(product_id);
CREATE INDEX idx_variants_barcode ON product_variants(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX idx_variants_sku ON product_variants(sku) WHERE sku IS NOT NULL;

-- Product sources (shopping websites)
CREATE TABLE product_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  adapter_type TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  scrape_frequency_hours INTEGER NOT NULL DEFAULT 24,
  rate_limit_ms INTEGER NOT NULL DEFAULT 2000,
  last_sync_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'running', 'error', 'disabled')),
  config JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sources_enabled ON product_sources(is_enabled) WHERE is_enabled = true;
CREATE INDEX idx_sources_status ON product_sources(status);

-- Source products (Store listings - links canonical product to specific store)
CREATE TABLE source_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  source_id UUID NOT NULL REFERENCES product_sources(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  source_product_id TEXT NOT NULL,
  current_price NUMERIC(10, 3) NOT NULL,
  original_price NUMERIC(10, 3),
  currency TEXT NOT NULL DEFAULT 'BHD',
  discount_percentage NUMERIC(5, 2),
  availability TEXT NOT NULL DEFAULT 'unknown' CHECK (availability IN ('in_stock', 'out_of_stock', 'limited', 'unknown')),
  product_url TEXT NOT NULL,
  image_url TEXT,
  is_available BOOLEAN NOT NULL DEFAULT true,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_success_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  -- Prevent duplicate source records
  UNIQUE(product_id, source_id, variant_id, source_product_id)
);

CREATE INDEX idx_source_products_product ON source_products(product_id);
CREATE INDEX idx_source_products_source ON source_products(source_id);
CREATE INDEX idx_source_products_availability ON source_products(is_available);
CREATE INDEX idx_source_products_price ON source_products(current_price);
CREATE INDEX idx_source_products_last_verified ON source_products(last_verified_at);
CREATE INDEX idx_source_products_source_id ON source_products(source_product_id);

-- Price history (tracks price changes over time)
CREATE TABLE price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_product_id UUID NOT NULL REFERENCES source_products(id) ON DELETE CASCADE,
  price NUMERIC(10, 3) NOT NULL,
  original_price NUMERIC(10, 3),
  availability TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_price_history_source_product ON price_history(source_product_id, recorded_at DESC);

-- ===========================================
-- SECTION 3: SCRAPING
-- ===========================================

-- Scraping jobs
CREATE TABLE scraping_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES product_sources(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  products_found INTEGER NOT NULL DEFAULT 0,
  products_added INTEGER NOT NULL DEFAULT 0,
  products_updated INTEGER NOT NULL DEFAULT 0,
  products_errored INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scraping_jobs_source ON scraping_jobs(source_id, created_at DESC);
CREATE INDEX idx_scraping_jobs_status ON scraping_jobs(status);
CREATE INDEX idx_scraping_jobs_recent ON scraping_jobs(created_at DESC);

-- Scraping logs
CREATE TABLE scraping_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES scraping_jobs(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error', 'debug')),
  message TEXT NOT NULL,
  details JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scraping_logs_job ON scraping_logs(job_id, created_at);
CREATE INDEX idx_scraping_logs_level ON scraping_logs(level);

-- ===========================================
-- SECTION 4: SHOPPING
-- ===========================================

-- Shopping lists
CREATE TABLE shopping_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'shopping', 'completed', 'archived')),
  estimated_total NUMERIC(10, 3) NOT NULL DEFAULT 0,
  actual_total NUMERIC(10, 3) NOT NULL DEFAULT 0,
  is_template BOOLEAN NOT NULL DEFAULT false,
  archived_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_shopping_lists_owner ON shopping_lists(owner_id, status, created_at DESC);
CREATE INDEX idx_shopping_lists_status ON shopping_lists(status);
CREATE INDEX idx_shopping_lists_template ON shopping_lists(is_template) WHERE is_template = true;

-- Shopping list members (sharing/collaboration)
CREATE TABLE shopping_list_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id UUID NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'planner', 'shopper')),
  assigned_by UUID REFERENCES profiles(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  UNIQUE(list_id, user_id)
);

CREATE INDEX idx_list_members_list ON shopping_list_members(list_id);
CREATE INDEX idx_list_members_user ON shopping_list_members(user_id, status);
CREATE INDEX idx_list_members_pending ON shopping_list_members(user_id, status) WHERE status = 'pending';

-- Shopping list items
CREATE TABLE shopping_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id UUID NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  custom_name TEXT,
  quantity NUMERIC(10, 3) NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'piece',
  preferred_source_id UUID REFERENCES product_sources(id) ON DELETE SET NULL,
  preferred_brand TEXT,
  max_price NUMERIC(10, 3),
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  category_sort INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'purchased', 'unavailable', 'substituted', 'skipped')),
  purchased_quantity NUMERIC(10, 3),
  actual_price NUMERIC(10, 3),
  replacement_text TEXT,
  shopper_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_list_items_list ON shopping_list_items(list_id, sort_order);
CREATE INDEX idx_list_items_product ON shopping_list_items(product_id);
CREATE INDEX idx_list_items_status ON shopping_list_items(list_id, status);

-- Item price snapshots (preserves price at time of adding to list)
CREATE TABLE item_price_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES shopping_list_items(id) ON DELETE CASCADE,
  estimated_price NUMERIC(10, 3) NOT NULL,
  estimated_source_id UUID REFERENCES product_sources(id) ON DELETE SET NULL,
  estimated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_price NUMERIC(10, 3),
  current_at TIMESTAMPTZ
);

CREATE INDEX idx_price_snapshots_item ON item_price_snapshots(item_id);

-- Item activity logs (audit trail)
CREATE TABLE item_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES shopping_list_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN (
    'added', 'removed', 'quantity_changed', 'price_changed',
    'marked_purchased', 'marked_unavailable', 'marked_substituted',
    'marked_skipped', 'note_added', 'status_changed', 'overridden'
  )),
  details JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_activity_logs_item ON item_activity_logs(item_id, created_at DESC);
CREATE INDEX idx_activity_logs_user ON item_activity_logs(user_id, created_at DESC);

-- ===========================================
-- SECTION 5: ROW LEVEL SECURITY
-- ===========================================

-- Enable RLS on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE scraping_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE scraping_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE shopping_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE shopping_list_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE shopping_list_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_price_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_activity_logs ENABLE ROW LEVEL SECURITY;

-- ===========================================
-- PROFILES POLICIES
-- ===========================================

-- All authenticated users can view active profiles
CREATE POLICY "profiles_select_authenticated"
ON profiles FOR SELECT
TO authenticated
USING (is_active = true);

-- Users can update their own profile
CREATE POLICY "profiles_update_own"
ON profiles FOR UPDATE
TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

-- Users can insert their own profile (triggered on signup)
CREATE POLICY "profiles_insert_own"
ON profiles FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = id);

-- ===========================================
-- NOTIFICATIONS POLICIES
-- ===========================================

-- Users can view their own notifications
CREATE POLICY "notifications_select_own"
ON notifications FOR SELECT
TO authenticated
USING (user_id = auth.uid());

-- Users can update their own notifications (mark as read)
CREATE POLICY "notifications_update_own"
ON notifications FOR UPDATE
TO authenticated
USING (user_id = auth.uid());

-- System can insert notifications (via service role)
-- No policy needed for authenticated users to insert

-- ===========================================
-- PRODUCT CATALOGUE POLICIES (Read-only for users)
-- ===========================================

-- All authenticated users can read active products
CREATE POLICY "products_select_authenticated"
ON products FOR SELECT
TO authenticated
USING (is_active = true);

-- All authenticated users can read categories
CREATE POLICY "categories_select_authenticated"
ON product_categories FOR SELECT
TO authenticated
USING (true);

-- All authenticated users can read variants
CREATE POLICY "variants_select_authenticated"
ON product_variants FOR SELECT
TO authenticated
USING (true);

-- All authenticated users can read sources (store names)
CREATE POLICY "sources_select_authenticated"
ON product_sources FOR SELECT
TO authenticated
USING (true);

-- All authenticated users can read store listings
CREATE POLICY "source_products_select_authenticated"
ON source_products FOR SELECT
TO authenticated
USING (true);

-- All authenticated users can read price history
CREATE POLICY "price_history_select_authenticated"
ON price_history FOR SELECT
TO authenticated
USING (true);

-- ===========================================
-- SCRAPING POLICIES (Admin only for management)
-- ===========================================

-- Admins can view scraping jobs
CREATE POLICY "scraping_jobs_select_admin"
ON scraping_jobs FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'
  )
);

-- Admins can view scraping logs
CREATE POLICY "scraping_logs_select_admin"
ON scraping_logs FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'
  )
);

-- ===========================================
-- SHOPPING LISTS POLICIES
-- ===========================================

-- Owners and accepted members can view lists
CREATE POLICY "shopping_lists_select_members"
ON shopping_lists FOR SELECT
TO authenticated
USING (
  owner_id = auth.uid()
  OR id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid()
  )
);

-- Owners can insert their own lists
CREATE POLICY "shopping_lists_insert_owner"
ON shopping_lists FOR INSERT
TO authenticated
WITH CHECK (owner_id = auth.uid());

-- Owners can update their lists
CREATE POLICY "shopping_lists_update_owner"
ON shopping_lists FOR UPDATE
TO authenticated
USING (owner_id = auth.uid());

-- Owners can delete their lists
CREATE POLICY "shopping_lists_delete_owner"
ON shopping_lists FOR DELETE
TO authenticated
USING (owner_id = auth.uid());

-- ===========================================
-- SHOPPING LIST MEMBERS POLICIES
-- ===========================================

-- Members can view list membership
CREATE POLICY "list_members_select"
ON shopping_list_members FOR SELECT
TO authenticated
USING (
  list_id IN (
    SELECT id FROM shopping_lists WHERE owner_id = auth.uid()
  )
  OR user_id = auth.uid()
);

-- List owners can manage members
CREATE POLICY "list_members_insert_owner"
ON shopping_list_members FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM shopping_lists WHERE id = list_id AND owner_id = auth.uid()
  )
);

-- List owners can update member status
CREATE POLICY "list_members_update"
ON shopping_list_members FOR UPDATE
TO authenticated
USING (
  -- Owner can update any member
  EXISTS (
    SELECT 1 FROM shopping_lists WHERE id = list_id AND owner_id = auth.uid()
  )
  -- Or user can update their own acceptance
  OR (user_id = auth.uid() AND role = 'shopper')
);

-- List owners can remove members
CREATE POLICY "list_members_delete_owner"
ON shopping_list_members FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM shopping_lists WHERE id = list_id AND owner_id = auth.uid()
  )
  OR user_id = auth.uid()
);

-- ===========================================
-- SHOPPING LIST ITEMS POLICIES
-- ===========================================

-- List members can view items
CREATE POLICY "list_items_select"
ON shopping_list_items FOR SELECT
TO authenticated
USING (
  list_id IN (
    SELECT id FROM shopping_lists WHERE owner_id = auth.uid()
  )
  OR list_id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid() AND status = 'accepted'
  )
);

-- List owners/planners can add items
CREATE POLICY "list_items_insert_planner"
ON shopping_list_items FOR INSERT
TO authenticated
WITH CHECK (
  list_id IN (
    SELECT id FROM shopping_lists WHERE owner_id = auth.uid()
  )
  OR list_id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid() AND role IN ('owner', 'planner') AND status = 'accepted'
  )
);

-- Shoppers can update purchase status; owners can update anything
CREATE POLICY "list_items_update"
ON shopping_list_items FOR UPDATE
TO authenticated
USING (
  list_id IN (
    SELECT id FROM shopping_lists WHERE owner_id = auth.uid()
  )
  OR list_id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid() AND status = 'accepted'
  )
);

-- List owners can delete items
CREATE POLICY "list_items_delete_planner"
ON shopping_list_items FOR DELETE
TO authenticated
USING (
  list_id IN (
    SELECT id FROM shopping_lists WHERE owner_id = auth.uid()
  )
  OR list_id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid() AND role IN ('owner', 'planner') AND status = 'accepted'
  )
);

-- ===========================================
-- PRICE SNAPSHOTS POLICIES
-- ===========================================

-- Members can view snapshots for their lists
CREATE POLICY "price_snapshots_select"
ON item_price_snapshots FOR SELECT
TO authenticated
USING (
  item_id IN (
    SELECT sli.id FROM shopping_list_items sli
    JOIN shopping_lists sl ON sl.id = sli.list_id
    WHERE sl.owner_id = auth.uid()
  )
  OR item_id IN (
    SELECT sli.id FROM shopping_list_items sli
    JOIN shopping_list_members slm ON slm.list_id = sli.list_id
    WHERE slm.user_id = auth.uid() AND slm.status = 'accepted'
  )
);

-- System inserts snapshots (via service role or trigger)
-- Authenticated users can insert via application logic
CREATE POLICY "price_snapshots_insert"
ON item_price_snapshots FOR INSERT
TO authenticated
WITH CHECK (
  item_id IN (
    SELECT sli.id FROM shopping_list_items sli
    JOIN shopping_lists sl ON sl.id = sli.list_id
    WHERE sl.owner_id = auth.uid()
  )
);

-- ===========================================
-- ACTIVITY LOGS POLICIES
-- ===========================================

-- Members can view activity for their lists
CREATE POLICY "activity_logs_select"
ON item_activity_logs FOR SELECT
TO authenticated
USING (
  item_id IN (
    SELECT sli.id FROM shopping_list_items sli
    JOIN shopping_lists sl ON sl.id = sli.list_id
    WHERE sl.owner_id = auth.uid()
  )
  OR item_id IN (
    SELECT sli.id FROM shopping_list_items sli
    JOIN shopping_list_members slm ON slm.list_id = sli.list_id
    WHERE slm.user_id = auth.uid() AND slm.status = 'accepted'
  )
);

-- ===========================================
-- SECTION 6: TRIGGERS
-- ===========================================

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trigger_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trigger_source_products_updated_at
  BEFORE UPDATE ON source_products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trigger_product_sources_updated_at
  BEFORE UPDATE ON product_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trigger_shopping_lists_updated_at
  BEFORE UPDATE ON shopping_lists
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trigger_shopping_list_items_updated_at
  BEFORE UPDATE ON shopping_list_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Auto-create profile on user signup
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO profiles (id, email, display_name, username)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'username'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- ===========================================
-- SECTION 7: FUNCTIONS
-- ===========================================

-- Calculate shopping list totals
CREATE OR REPLACE FUNCTION calculate_list_totals(p_list_id UUID)
RETURNS TABLE(estimated_total NUMERIC, actual_total NUMERIC, item_count INTEGER, purchased_count INTEGER, unavailable_count INTEGER) AS $$
BEGIN
  RETURN QUERY
  SELECT 
    COALESCE(SUM(ips.estimated_price * sli.quantity), 0)::NUMERIC as estimated_total,
    COALESCE(SUM(sli.actual_price * COALESCE(sli.purchased_quantity, sli.quantity)), 0)::NUMERIC as actual_total,
    COUNT(*)::INTEGER as item_count,
    COUNT(*) FILTER (WHERE sli.status = 'purchased')::INTEGER as purchased_count,
    COUNT(*) FILTER (WHERE sli.status = 'unavailable')::INTEGER as unavailable_count
  FROM shopping_list_items sli
  LEFT JOIN item_price_snapshots ips ON ips.item_id = sli.id
  WHERE sli.list_id = p_list_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Get lowest price for a product across all stores
CREATE OR REPLACE FUNCTION get_lowest_price(p_product_id UUID, p_variant_id UUID DEFAULT NULL)
RETURNS TABLE(source_id UUID, source_name TEXT, price NUMERIC, is_available BOOLEAN, last_verified TIMESTAMPTZ) AS $$
BEGIN
  RETURN QUERY
  SELECT sp.source_id, ps.name, sp.current_price, sp.is_available, sp.last_verified_at
  FROM source_products sp
  JOIN product_sources ps ON ps.id = sp.source_id
  WHERE sp.product_id = p_product_id
    AND (p_variant_id IS NULL OR sp.variant_id = p_variant_id)
    AND ps.is_enabled = true
  ORDER BY sp.current_price ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ===========================================
-- Smart Shopping Bahrain - Seed Data
-- Description: Development seed data for testing
-- WARNING: This is for development only. Never run in production.
-- ===========================================

-- ===========================================
-- SECTION 1: Product Categories
-- ===========================================

INSERT INTO product_categories (id, name, slug, sort_order) VALUES
  ('e7b25e80-f362-5e5b-89c0-0e64702b203c', 'Dairy & Eggs', 'dairy-eggs', 1),
  ('3167cd2e-38cc-591b-a5f2-81672329f97b', 'Bread & Bakery', 'bread-bakery', 2),
  ('342780d7-eb52-5f0f-a2f6-ae6f1e7beb46', 'Fruits & Vegetables', 'fruits-vegetables', 3),
  ('24585721-3d99-56b2-869a-8d90f8dd4a82', 'Meat & Poultry', 'meat-poultry', 4),
  ('0c72f260-2707-5b47-aee9-9c2b6218e9f6', 'Fish & Seafood', 'fish-seafood', 5),
  ('e2aa2cc9-64a3-5e03-a16e-69d96ff82ac8', 'Beverages', 'beverages', 6),
  ('afb8dcc5-9262-521f-aa42-401eab1b7065', 'Snacks & Biscuits', 'snacks-biscuits', 7),
  ('6f9e0c8d-c7b3-5b89-8b16-86de6f4946fb', 'Cereals & Breakfast', 'cereals-breakfast', 8),
  ('0bbc3fc6-ee7c-55b2-8e65-00195d43b604', 'Canned & Packaged Food', 'canned-packaged', 9),
  ('6033ae98-3bea-5823-ad68-f2da302a3225', 'Condiments & Sauces', 'condiments-sauces', 10),
  ('7690e5eb-1bd0-550c-b667-06e30d9929dd', 'Frozen Food', 'frozen-food', 11),
  ('cb81d716-0626-5a82-8a1e-b5a1806953fa', 'Household Cleaning', 'household-cleaning', 12),
  ('5fdc8aae-d5e1-5dc2-a832-f3db4060a76f', 'Personal Care', 'personal-care', 13),
  ('d99b5796-2768-5337-8ee5-a5ee3570f5c3', 'Baby Products', 'baby-products', 14),
  ('f82cb894-3535-5455-b6c1-bfd6f6b21d8a', 'Pet Supplies', 'pet-supplies', 15);

-- Sub-categories for Dairy
INSERT INTO product_categories (id, name, slug, parent_id, sort_order) VALUES
  ('db2ae0e9-d191-5d21-b8ea-2c901ea17688', 'Milk', 'milk', 'e7b25e80-f362-5e5b-89c0-0e64702b203c', 1),
  ('92ee1918-707f-54bf-b6b3-dd334a4a77a9', 'Cheese', 'cheese', 'e7b25e80-f362-5e5b-89c0-0e64702b203c', 2),
  ('fa8fdfae-ef4a-54f3-9567-d00e7ee279ba', 'Yogurt', 'yogurt', 'e7b25e80-f362-5e5b-89c0-0e64702b203c', 3),
  ('70f98290-e71e-5531-9bdc-0a77f7ae3c37', 'Butter & Ghee', 'butter-ghee', 'e7b25e80-f362-5e5b-89c0-0e64702b203c', 4),
  ('791cc2f6-0d7b-55ad-828a-599d5681253a', 'Eggs', 'eggs', 'e7b25e80-f362-5e5b-89c0-0e64702b203c', 5);

-- Sub-categories for Beverages
INSERT INTO product_categories (id, name, slug, parent_id, sort_order) VALUES
  ('dc174bac-f14f-5977-88cb-ae7f94d5240c', 'Water', 'water', 'e2aa2cc9-64a3-5e03-a16e-69d96ff82ac8', 1),
  ('d7976f69-255a-5dae-9a32-af41af9d82bf', 'Juices', 'juices', 'e2aa2cc9-64a3-5e03-a16e-69d96ff82ac8', 2),
  ('4d166248-4221-5d11-9cc2-e9ef0c627195', 'Soft Drinks', 'soft-drinks', 'e2aa2cc9-64a3-5e03-a16e-69d96ff82ac8', 3),
  ('9546af1c-bf15-520b-a84f-36820f0581ef', 'Tea & Coffee', 'tea-coffee', 'e2aa2cc9-64a3-5e03-a16e-69d96ff82ac8', 4);

-- ===========================================
-- SECTION 2: Product Sources (Placeholder)
-- ===========================================

-- NOTE: Actual sources will be added when website URLs are provided
-- These are placeholder entries for development testing

INSERT INTO product_sources (id, name, base_url, adapter_type, is_enabled, scrape_frequency_hours, rate_limit_ms, status) VALUES
  ('2e62532e-b85a-5fdf-a524-5135f74971e4', 'Demo Store A', 'https://demo-store-a.example.com', 'demo', false, 24, 2000, 'idle'),
  ('b9d41d80-65c3-510d-8899-7e3672c70418', 'Demo Store B', 'https://demo-store-b.example.com', 'demo', false, 24, 2000, 'idle');

-- ===========================================
-- SECTION 3: Sample Products (Development Data)
-- ===========================================

-- Dairy Products
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('4084292c-9e77-5f46-a2cf-9135f3027c15', 'Almarai Fresh Milk 1L', 'Almarai', 'db2ae0e9-d191-5d21-b8ea-2c901ea17688', 'Fresh pasteurized full cream milk', NULL),
  ('ed8c7554-0279-5e9b-8a5c-c26df3f9a76a', 'Almarai Fresh Milk 2L', 'Almarai', 'db2ae0e9-d191-5d21-b8ea-2c901ea17688', 'Fresh pasteurized full cream milk family size', NULL),
  ('fc14b8de-97dc-5a81-b516-bf0e91a125f6', 'Nadoca Full Cream Milk 1L', 'Nadoca', 'db2ae0e9-d191-5d21-b8ea-2c901ea17688', 'Full cream UHT milk', NULL),
  ('5021ed5c-0ac8-5abc-ae63-80bc81b91071', 'Almarai Laban Up 250ml', 'Almarai', 'fa8fdfae-ef4a-54f3-9567-d00e7ee279ba', 'Flavored fermented milk drink', NULL),
  ('a279abcf-4540-557d-9e6e-a1c63574bab2', 'Kraft Cheddar Cheese Slices', 'Kraft', '92ee1918-707f-54bf-b6b3-dd334a4a77a9', 'Processed cheddar cheese slices 300g', NULL),
  ('8f807712-0eb7-59c4-9d46-5eefadf521de', 'Almarai Kefir 250ml', 'Almarai', 'fa8fdfae-ef4a-54f3-9567-d00e7ee279ba', 'Plain kefir fermented milk', NULL),
  ('bc41b20d-6233-5bd1-91d6-4f7f0922a9bf', 'Nadoca Butter 200g', 'Nadoca', '70f98290-e71e-5531-9bdc-0a77f7ae3c37', 'Salted butter', NULL),
  ('23374ba5-70ed-5858-9c21-69dcee6f3fcd', 'Al Bayda Fresh Eggs 30pk', 'Al Bayda', '791cc2f6-0d7b-55ad-828a-599d5681253a', 'Fresh table eggs 30 pack', NULL);

-- Bakery
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('2fc81c5c-2f7b-56c4-aa79-7826e07e2579', 'Fine White Bread', 'Fine', '3167cd2e-38cc-591b-a5f2-81672329f97b', 'White sandwich bread 450g', NULL),
  ('061e787a-20f4-5c9b-88e0-ff8d4f2b7ae2', 'Gulf Arabic Bread', 'Gulf', '3167cd2e-38cc-591b-a5f2-81672329f97b', 'Traditional Arabic flat bread 10 pack', NULL);

-- Beverages
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('8dcc626e-d664-548b-a98f-a29a32885ebc', 'Al Ain Mineral Water 1.5L', 'Al Ain', 'dc174bac-f14f-5977-88cb-ae7f94d5240c', 'Natural mineral water', NULL),
  ('08d01245-f5ea-5df9-aaed-4a167d929155', 'Al Ain Mineral Water 500ml 12pk', 'Al Ain', 'dc174bac-f14f-5977-88cb-ae7f94d5240c', 'Natural mineral water 12 bottle pack', NULL),
  ('a8d5a9be-a4b2-5d09-aecc-cfb322f097e2', 'Pepsi 330ml', 'Pepsi', '4d166248-4221-5d11-9cc2-e9ef0c627195', 'Carbonated soft drink', NULL),
  ('7a5f8929-be38-58a6-ab8a-41a8079cacbd', 'Coca Cola 330ml', 'Coca Cola', '4d166248-4221-5d11-9cc2-e9ef0c627195', 'Carbonated soft drink', NULL),
  ('ae9014d8-fcfc-5796-82a1-4ee6bdf41a66', 'Al Rabiah Apple Juice 1L', 'Al Rabiah', 'd7976f69-255a-5dae-9a32-af41af9d82bf', 'Apple juice drink', NULL);

-- Snacks
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('b2a28658-9b3e-5d3d-99fc-3ab24d33d9e3', 'Lays Classic Chips 170g', 'Lays', 'afb8dcc5-9262-521f-aa42-401eab1b7065', 'Classic salted potato chips', NULL),
  ('88439dc9-f7bd-523b-bcf1-ede6735e4981', 'Hallabi Corn Sticks 100g', 'Hallabi', 'afb8dcc5-9262-521f-aa42-401eab1b7065', 'Corn sticks cheese flavor', NULL),
  ('037e211f-d216-5a72-9886-70dfe3e1f6e6', 'Oreo Original 154g', 'Oreo', 'afb8dcc5-9262-521f-aa42-401eab1b7065', 'Chocolate sandwich cookies', NULL);

-- Canned & Packaged
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('b9253155-9a81-596e-9f5f-12f5340bd9c1', 'Halal Chicken Luncheon 340g', 'Halal', '0bbc3fc6-ee7c-55b2-8e65-00195d43b604', 'Chicken luncheon meat', NULL),
  ('e9e3cef8-8593-582a-baaa-b7f308962f06', 'Americana Chicken Nuggets 400g', 'Americana', '7690e5eb-1bd0-550c-b667-06e30d9929dd', 'Breaded chicken nuggets', NULL);

-- ===========================================
-- SECTION 4: Product Variants
-- ===========================================

INSERT INTO product_variants (id, product_id, name, size_weight, barcode) VALUES
  ('3c2bfc33-74d1-5528-8036-58945d47b839', '4084292c-9e77-5f46-a2cf-9135f3027c15', 'Almarai Fresh Milk 1L', '1 Liter', '6087100110014'),
  ('835a860b-b8d9-50bb-b28a-0abe330df29e', 'ed8c7554-0279-5e9b-8a5c-c26df3f9a76a', 'Almarai Fresh Milk 2L', '2 Liters', '6087100110021'),
  ('216da87a-8202-530a-b453-78911686fa6a', 'fc14b8de-97dc-5a81-b516-bf0e91a125f6', 'Nadoca Full Cream Milk 1L', '1 Liter', '6087100210011'),
  ('ac358f14-3600-5a35-96cc-1fba6e7b77f5', 'a279abcf-4540-557d-9e6e-a1c63574bab2', 'Kraft Cheddar Cheese Slices 300g', '300g', '6087100310018'),
  ('4bc8ca70-e56f-5bc2-80ec-d7c421caa118', 'a279abcf-4540-557d-9e6e-a1c63574bab2', 'Kraft Cheddar Cheese Slices 600g', '600g', '6087100310025'),
  ('4ff434a4-21be-59ca-aaa4-126a83b8ace9', '8dcc626e-d664-548b-a98f-a29a32885ebc', 'Al Ain Mineral Water 1.5L', '1.5 Liters', '6087100410015'),
  ('13275cd3-7429-5de2-8e43-2691a27dfad4', 'a8d5a9be-a4b2-5d09-aecc-cfb322f097e2', 'Pepsi 330ml', '330ml', '6087100510012'),
  ('73b698d0-ab55-523f-b4a6-f6710279de7c', 'a8d5a9be-a4b2-5d09-aecc-cfb322f097e2', 'Pepsi 1.25L', '1.25 Liters', '6087100510029');

-- ===========================================
-- SECTION 5: Sample Source Products (Demo Data)
-- ===========================================

-- Demo store listings for development
INSERT INTO source_products (product_id, source_id, variant_id, source_product_id, current_price, original_price, availability, product_url, is_available, last_verified_at, last_success_at) VALUES
  ('4084292c-9e77-5f46-a2cf-9135f3027c15', '2e62532e-b85a-5fdf-a524-5135f74971e4', '3c2bfc33-74d1-5528-8036-58945d47b839', 'DSA-001', 0.650, NULL, 'in_stock', 'https://demo-store-a.example.com/p/001', true, NOW(), NOW()),
  ('4084292c-9e77-5f46-a2cf-9135f3027c15', 'b9d41d80-65c3-510d-8899-7e3672c70418', '3c2bfc33-74d1-5528-8036-58945d47b839', 'DSB-001', 0.700, NULL, 'in_stock', 'https://demo-store-b.example.com/p/001', true, NOW(), NOW()),
  ('ed8c7554-0279-5e9b-8a5c-c26df3f9a76a', '2e62532e-b85a-5fdf-a524-5135f74971e4', '835a860b-b8d9-50bb-b28a-0abe330df29e', 'DSA-002', 1.150, NULL, 'in_stock', 'https://demo-store-a.example.com/p/002', true, NOW(), NOW()),
  ('fc14b8de-97dc-5a81-b516-bf0e91a125f6', '2e62532e-b85a-5fdf-a524-5135f74971e4', '216da87a-8202-530a-b453-78911686fa6a', 'DSA-003', 0.580, NULL, 'in_stock', 'https://demo-store-a.example.com/p/003', true, NOW(), NOW()),
  ('fc14b8de-97dc-5a81-b516-bf0e91a125f6', 'b9d41d80-65c3-510d-8899-7e3672c70418', '216da87a-8202-530a-b453-78911686fa6a', 'DSB-003', 0.600, NULL, 'in_stock', 'https://demo-store-b.example.com/p/003', true, NOW(), NOW()),
  ('a279abcf-4540-557d-9e6e-a1c63574bab2', '2e62532e-b85a-5fdf-a524-5135f74971e4', 'ac358f14-3600-5a35-96cc-1fba6e7b77f5', 'DSA-005', 1.850, 2.100, 'in_stock', 'https://demo-store-a.example.com/p/005', true, NOW(), NOW()),
  ('a279abcf-4540-557d-9e6e-a1c63574bab2', 'b9d41d80-65c3-510d-8899-7e3672c70418', 'ac358f14-3600-5a35-96cc-1fba6e7b77f5', 'DSB-005', 1.950, NULL, 'in_stock', 'https://demo-store-b.example.com/p/005', true, NOW(), NOW()),
  ('8dcc626e-d664-548b-a98f-a29a32885ebc', '2e62532e-b85a-5fdf-a524-5135f74971e4', '4ff434a4-21be-59ca-aaa4-126a83b8ace9', 'DSA-011', 0.350, NULL, 'in_stock', 'https://demo-store-a.example.com/p/011', true, NOW(), NOW()),
  ('8dcc626e-d664-548b-a98f-a29a32885ebc', 'b9d41d80-65c3-510d-8899-7e3672c70418', '4ff434a4-21be-59ca-aaa4-126a83b8ace9', 'DSB-011', 0.300, NULL, 'in_stock', 'https://demo-store-b.example.com/p/011', true, NOW(), NOW()),
  ('a8d5a9be-a4b2-5d09-aecc-cfb322f097e2', '2e62532e-b85a-5fdf-a524-5135f74971e4', '13275cd3-7429-5de2-8e43-2691a27dfad4', 'DSA-013', 0.300, NULL, 'in_stock', 'https://demo-store-a.example.com/p/013', true, NOW(), NOW()),
  ('a8d5a9be-a4b2-5d09-aecc-cfb322f097e2', 'b9d41d80-65c3-510d-8899-7e3672c70418', '13275cd3-7429-5de2-8e43-2691a27dfad4', 'DSB-013', 0.280, NULL, 'in_stock', 'https://demo-store-b.example.com/p/013', true, NOW(), NOW()),
  ('7a5f8929-be38-58a6-ab8a-41a8079cacbd', '2e62532e-b85a-5fdf-a524-5135f74971e4', NULL, 'DSA-014', 0.300, NULL, 'in_stock', 'https://demo-store-a.example.com/p/014', true, NOW(), NOW()),
  ('b2a28658-9b3e-5d3d-99fc-3ab24d33d9e3', '2e62532e-b85a-5fdf-a524-5135f74971e4', NULL, 'DSA-016', 1.250, NULL, 'in_stock', 'https://demo-store-a.example.com/p/016', true, NOW(), NOW()),
  ('037e211f-d216-5a72-9886-70dfe3e1f6e6', '2e62532e-b85a-5fdf-a524-5135f74971e4', NULL, 'DSA-018', 0.950, 1.100, 'in_stock', 'https://demo-store-a.example.com/p/018', true, NOW(), NOW()),
  ('e9e3cef8-8593-582a-baaa-b7f308962f06', '2e62532e-b85a-5fdf-a524-5135f74971e4', NULL, 'DSA-020', 2.500, NULL, 'in_stock', 'https://demo-store-a.example.com/p/020', true, NOW(), NOW());

-- ===========================================
-- SECTION 6: Sample Price History
-- ===========================================

INSERT INTO price_history (source_product_id, price, original_price, availability, recorded_at)
SELECT id, current_price, original_price, availability, NOW() - INTERVAL '7 days'
FROM source_products WHERE source_id = '2e62532e-b85a-5fdf-a524-5135f74971e4';

INSERT INTO price_history (source_product_id, price, original_price, availability, recorded_at)
SELECT id, current_price * 1.05, original_price, availability, NOW() - INTERVAL '14 days'
FROM source_products WHERE source_id = '2e62532e-b85a-5fdf-a524-5135f74971e4';

-- ===========================================
-- NOTE: This seed data is for development only.
-- All product information above is fictional and used solely for UI testing.
-- Real product data will come from scraping actual Bahrain shopping websites.
-- ===========================================
