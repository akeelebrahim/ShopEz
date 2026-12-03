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
