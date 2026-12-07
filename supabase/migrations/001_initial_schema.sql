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
