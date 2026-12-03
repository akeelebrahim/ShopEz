# Database Documentation – Smart Shopping Bahrain

## Overview

The database uses PostgreSQL (via Supabase) with Row Level Security (RLS) for all tables. All monetary values use `NUMERIC(10,3)` for BHD (3 decimal places). Timestamps are stored in UTC and displayed in Asia/Bahrain timezone.

---

## Schema Summary

### Tables (15 total)

| Table | Purpose | Key Relationships |
|-------|---------|-------------------|
| `profiles` | User profiles (extends auth.users) | 1:1 with auth.users |
| `notifications` | In-app notifications | N:1 → profiles |
| `product_categories` | Hierarchical categories | Self-referencing (parent) |
| `products` | Canonical product identity | 1:N → variants, source_products |
| `product_variants` | Product size/flavor variations | N:1 → products |
| `product_sources` | Shopping website configurations | 1:N → source_products, scraping_jobs |
| `source_products` | Store-specific product listings | N:1 → products, product_sources |
| `price_history` | Historical price records | N:1 → source_products |
| `scraping_jobs` | Scraping execution records | N:1 → product_sources |
| `scraping_logs` | Scraping execution logs | N:1 → scraping_jobs |
| `shopping_lists` | Shopping list headers | 1:N → members, items |
| `shopping_list_members` | List sharing/collaboration | N:1 → shopping_lists, profiles |
| `shopping_list_items` | Individual list items | 1:1 → price_snapshots |
| `item_price_snapshots` | Price at time of adding | 1:1 → shopping_list_items |
| `item_activity_logs` | Audit trail for item changes | N:1 → shopping_list_items |

---

## Key Design Decisions

### 1. Canonical Product Model

Products are separated into:
- **`products`**: Represents a unique product identity (e.g., "Almarai Fresh Milk")
- **`source_products`**: Represents the same product at a specific store with store-specific price, URL, availability

This allows:
- Price comparison across stores
- Avoiding duplicate product entries
- Independent availability tracking per store

### 2. Price Snapshots

When a product is added to a shopping list, a `item_price_snapshots` record captures the current price. This ensures:
- Shopping lists don't silently change when catalogue prices update
- Users see both the price when they added the item AND the current price
- Estimated vs actual calculations are accurate

### 3. Soft Status Management

- Products use `is_active` flag (never hard delete)
- Shopping lists use `archived_at` timestamp
- Source products track `last_verified_at` and `last_success_at` separately
- Failed scrapes don't mark products unavailable

### 4. BHD Currency

All monetary columns use `NUMERIC(10,3)`:
- 10 digits total (supports prices up to 9,999,999.999 BHD)
- 3 decimal places (matches Bahraini Dinar fils)
- No floating-point arithmetic for financial calculations

---

## Row Level Security Summary

| Table | Who Can Read | Who Can Write |
|-------|-------------|---------------|
| profiles | All authenticated (active only) | Own profile + admin |
| notifications | Own notifications only | System (service role) |
| products | All authenticated (active only) | Admin/Scraper (service role) |
| product_categories | All authenticated | Admin only |
| product_variants | All authenticated | Admin/Scraper |
| product_sources | All authenticated | Admin only |
| source_products | All authenticated | Scraper (service role) |
| price_history | All authenticated | Scraper (service role) |
| scraping_jobs | Admin only | Scraper (service role) |
| scraping_logs | Admin only | Scraper (service role) |
| shopping_lists | Owner + accepted members | Owner |
| shopping_list_members | Owner + self | Owner (assign) + self (accept) |
| shopping_list_items | List members | Planner (add/edit) + Shopper (purchase status) |
| item_price_snapshots | List members | System (on item add) |
| item_activity_logs | List members | System (on changes) |

---

## Indexes

Full-text search is implemented using PostgreSQL GIN indexes on product name + brand. All foreign keys and frequently filtered columns have indexes. See the migration file for complete index definitions.

---

## Triggers

| Trigger | Table | Purpose |
|---------|-------|---------|
| `update_updated_at()` | Multiple tables | Auto-update `updated_at` on row modification |
| `handle_new_user()` | auth.users → profiles | Auto-create profile on user registration |

---

## Functions

| Function | Purpose |
|----------|---------|
| `calculate_list_totals(list_id)` | Returns estimated/actual totals and item counts |
| `get_lowest_price(product_id, variant_id)` | Returns all store prices sorted lowest first |

---

## Migration Strategy

1. All schema changes go through SQL migration files in `supabase/migrations/`
2. Migrations are numbered sequentially (001_, 002_, etc.)
3. Apply via Supabase CLI: `supabase db push`
4. Never manually edit production schema
5. Each migration is reversible where practical
