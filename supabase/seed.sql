-- ===========================================
-- Smart Shopping Bahrain - Seed Data
-- Description: Development seed data for testing
-- WARNING: This is for development only. Never run in production.
-- ===========================================

-- ===========================================
-- SECTION 1: Product Categories
-- ===========================================

INSERT INTO product_categories (id, name, slug, sort_order) VALUES
  ('cat-dairy', 'Dairy & Eggs', 'dairy-eggs', 1),
  ('cat-bakery', 'Bread & Bakery', 'bread-bakery', 2),
  ('cat-fruits', 'Fruits & Vegetables', 'fruits-vegetables', 3),
  ('cat-meat', 'Meat & Poultry', 'meat-poultry', 4),
  ('cat-seafood', 'Fish & Seafood', 'fish-seafood', 5),
  ('cat-beverages', 'Beverages', 'beverages', 6),
  ('cat-snacks', 'Snacks & Biscuits', 'snacks-biscuits', 7),
  ('cat-cereals', 'Cereals & Breakfast', 'cereals-breakfast', 8),
  ('cat-canned', 'Canned & Packaged Food', 'canned-packaged', 9),
  ('cat-condiments', 'Condiments & Sauces', 'condiments-sauces', 10),
  ('cat-frozen', 'Frozen Food', 'frozen-food', 11),
  ('cat-cleaning', 'Household Cleaning', 'household-cleaning', 12),
  ('cat-personal', 'Personal Care', 'personal-care', 13),
  ('cat-baby', 'Baby Products', 'baby-products', 14),
  ('cat-pet', 'Pet Supplies', 'pet-supplies', 15);

-- Sub-categories for Dairy
INSERT INTO product_categories (id, name, slug, parent_id, sort_order) VALUES
  ('cat-milk', 'Milk', 'milk', 'cat-dairy', 1),
  ('cat-cheese', 'Cheese', 'cheese', 'cat-dairy', 2),
  ('cat-yogurt', 'Yogurt', 'yogurt', 'cat-dairy', 3),
  ('cat-butter', 'Butter & Ghee', 'butter-ghee', 'cat-dairy', 4),
  ('cat-eggs', 'Eggs', 'eggs', 'cat-dairy', 5);

-- Sub-categories for Beverages
INSERT INTO product_categories (id, name, slug, parent_id, sort_order) VALUES
  ('cat-water', 'Water', 'water', 'cat-beverages', 1),
  ('cat-juice', 'Juices', 'juices', 'cat-beverages', 2),
  ('cat-soft-drinks', 'Soft Drinks', 'soft-drinks', 'cat-beverages', 3),
  ('cat-tea-coffee', 'Tea & Coffee', 'tea-coffee', 'cat-beverages', 4);

-- ===========================================
-- SECTION 2: Product Sources (Placeholder)
-- ===========================================

-- NOTE: Actual sources will be added when website URLs are provided
-- These are placeholder entries for development testing

INSERT INTO product_sources (id, name, base_url, adapter_type, is_enabled, scrape_frequency_hours, rate_limit_ms, status) VALUES
  ('source-demo-store-a', 'Demo Store A', 'https://demo-store-a.example.com', 'demo', false, 24, 2000, 'idle'),
  ('source-demo-store-b', 'Demo Store B', 'https://demo-store-b.example.com', 'demo', false, 24, 2000, 'idle');

-- ===========================================
-- SECTION 3: Sample Products (Development Data)
-- ===========================================

-- Dairy Products
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('prod-001', 'Almarai Fresh Milk 1L', 'Almarai', 'cat-milk', 'Fresh pasteurized full cream milk', NULL),
  ('prod-002', 'Almarai Fresh Milk 2L', 'Almarai', 'cat-milk', 'Fresh pasteurized full cream milk family size', NULL),
  ('prod-003', 'Nadoca Full Cream Milk 1L', 'Nadoca', 'cat-milk', 'Full cream UHT milk', NULL),
  ('prod-004', 'Almarai Laban Up 250ml', 'Almarai', 'cat-yogurt', 'Flavored fermented milk drink', NULL),
  ('prod-005', 'Kraft Cheddar Cheese Slices', 'Kraft', 'cat-cheese', 'Processed cheddar cheese slices 300g', NULL),
  ('prod-006', 'Almarai Kefir 250ml', 'Almarai', 'cat-yogurt', 'Plain kefir fermented milk', NULL),
  ('prod-007', 'Nadoca Butter 200g', 'Nadoca', 'cat-butter', 'Salted butter', NULL),
  ('prod-008', 'Al Bayda Fresh Eggs 30pk', 'Al Bayda', 'cat-eggs', 'Fresh table eggs 30 pack', NULL);

-- Bakery
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('prod-009', 'Fine White Bread', 'Fine', 'cat-bakery', 'White sandwich bread 450g', NULL),
  ('prod-010', 'Gulf Arabic Bread', 'Gulf', 'cat-bakery', 'Traditional Arabic flat bread 10 pack', NULL);

-- Beverages
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('prod-011', 'Al Ain Mineral Water 1.5L', 'Al Ain', 'cat-water', 'Natural mineral water', NULL),
  ('prod-012', 'Al Ain Mineral Water 500ml 12pk', 'Al Ain', 'cat-water', 'Natural mineral water 12 bottle pack', NULL),
  ('prod-013', 'Pepsi 330ml', 'Pepsi', 'cat-soft-drinks', 'Carbonated soft drink', NULL),
  ('prod-014', 'Coca Cola 330ml', 'Coca Cola', 'cat-soft-drinks', 'Carbonated soft drink', NULL),
  ('prod-015', 'Al Rabiah Apple Juice 1L', 'Al Rabiah', 'cat-juice', 'Apple juice drink', NULL);

-- Snacks
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('prod-016', 'Lays Classic Chips 170g', 'Lays', 'cat-snacks', 'Classic salted potato chips', NULL),
  ('prod-017', 'Hallabi Corn Sticks 100g', 'Hallabi', 'cat-snacks', 'Corn sticks cheese flavor', NULL),
  ('prod-018', 'Oreo Original 154g', 'Oreo', 'cat-snacks', 'Chocolate sandwich cookies', NULL);

-- Canned & Packaged
INSERT INTO products (id, name, brand, category_id, description, base_image_url) VALUES
  ('prod-019', 'Halal Chicken Luncheon 340g', 'Halal', 'cat-canned', 'Chicken luncheon meat', NULL),
  ('prod-020', 'Americana Chicken Nuggets 400g', 'Americana', 'cat-frozen', 'Breaded chicken nuggets', NULL);

-- ===========================================
-- SECTION 4: Product Variants
-- ===========================================

INSERT INTO product_variants (id, product_id, name, size_weight, barcode) VALUES
  ('var-001', 'prod-001', 'Almarai Fresh Milk 1L', '1 Liter', '6087100110014'),
  ('var-002', 'prod-002', 'Almarai Fresh Milk 2L', '2 Liters', '6087100110021'),
  ('var-003', 'prod-003', 'Nadoca Full Cream Milk 1L', '1 Liter', '6087100210011'),
  ('var-004', 'prod-005', 'Kraft Cheddar Cheese Slices 300g', '300g', '6087100310018'),
  ('var-005', 'prod-005', 'Kraft Cheddar Cheese Slices 600g', '600g', '6087100310025'),
  ('var-006', 'prod-011', 'Al Ain Mineral Water 1.5L', '1.5 Liters', '6087100410015'),
  ('var-007', 'prod-013', 'Pepsi 330ml', '330ml', '6087100510012'),
  ('var-008', 'prod-013', 'Pepsi 1.25L', '1.25 Liters', '6087100510029');

-- ===========================================
-- SECTION 5: Sample Source Products (Demo Data)
-- ===========================================

-- Demo store listings for development
INSERT INTO source_products (product_id, source_id, variant_id, source_product_id, current_price, original_price, availability, product_url, is_available, last_verified_at, last_success_at) VALUES
  ('prod-001', 'source-demo-store-a', 'var-001', 'DSA-001', 0.650, NULL, 'in_stock', 'https://demo-store-a.example.com/p/001', true, NOW(), NOW()),
  ('prod-001', 'source-demo-store-b', 'var-001', 'DSB-001', 0.700, NULL, 'in_stock', 'https://demo-store-b.example.com/p/001', true, NOW(), NOW()),
  ('prod-002', 'source-demo-store-a', 'var-002', 'DSA-002', 1.150, NULL, 'in_stock', 'https://demo-store-a.example.com/p/002', true, NOW(), NOW()),
  ('prod-003', 'source-demo-store-a', 'var-003', 'DSA-003', 0.580, NULL, 'in_stock', 'https://demo-store-a.example.com/p/003', true, NOW(), NOW()),
  ('prod-003', 'source-demo-store-b', 'var-003', 'DSB-003', 0.600, NULL, 'in_stock', 'https://demo-store-b.example.com/p/003', true, NOW(), NOW()),
  ('prod-005', 'source-demo-store-a', 'var-004', 'DSA-005', 1.850, 2.100, 'in_stock', 'https://demo-store-a.example.com/p/005', true, NOW(), NOW()),
  ('prod-005', 'source-demo-store-b', 'var-004', 'DSB-005', 1.950, NULL, 'in_stock', 'https://demo-store-b.example.com/p/005', true, NOW(), NOW()),
  ('prod-011', 'source-demo-store-a', 'var-006', 'DSA-011', 0.350, NULL, 'in_stock', 'https://demo-store-a.example.com/p/011', true, NOW(), NOW()),
  ('prod-011', 'source-demo-store-b', 'var-006', 'DSB-011', 0.300, NULL, 'in_stock', 'https://demo-store-b.example.com/p/011', true, NOW(), NOW()),
  ('prod-013', 'source-demo-store-a', 'var-007', 'DSA-013', 0.300, NULL, 'in_stock', 'https://demo-store-a.example.com/p/013', true, NOW(), NOW()),
  ('prod-013', 'source-demo-store-b', 'var-007', 'DSB-013', 0.280, NULL, 'in_stock', 'https://demo-store-b.example.com/p/013', true, NOW(), NOW()),
  ('prod-014', 'source-demo-store-a', NULL, 'DSA-014', 0.300, NULL, 'in_stock', 'https://demo-store-a.example.com/p/014', true, NOW(), NOW()),
  ('prod-016', 'source-demo-store-a', NULL, 'DSA-016', 1.250, NULL, 'in_stock', 'https://demo-store-a.example.com/p/016', true, NOW(), NOW()),
  ('prod-018', 'source-demo-store-a', NULL, 'DSA-018', 0.950, 1.100, 'in_stock', 'https://demo-store-a.example.com/p/018', true, NOW(), NOW()),
  ('prod-020', 'source-demo-store-a', NULL, 'DSA-020', 2.500, NULL, 'in_stock', 'https://demo-store-a.example.com/p/020', true, NOW(), NOW());

-- ===========================================
-- SECTION 6: Sample Price History
-- ===========================================

INSERT INTO price_history (source_product_id, price, original_price, availability, recorded_at)
SELECT id, current_price, original_price, availability, NOW() - INTERVAL '7 days'
FROM source_products WHERE source_id = 'source-demo-store-a';

INSERT INTO price_history (source_product_id, price, original_price, availability, recorded_at)
SELECT id, current_price * 1.05, original_price, availability, NOW() - INTERVAL '14 days'
FROM source_products WHERE source_id = 'source-demo-store-a';

-- ===========================================
-- NOTE: This seed data is for development only.
-- All product information above is fictional and used solely for UI testing.
-- Real product data will come from scraping actual Bahrain shopping websites.
-- ===========================================
