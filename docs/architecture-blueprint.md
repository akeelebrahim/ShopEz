# Smart Shopping Bahrain – Technical Architecture Blueprint

> Version: 1.0.0  
> Status: Awaiting Approval  
> Date: 2026

---

## Table of Contents

- [A. System Architecture](#a-system-architecture)
- [B. System Architecture Diagram](#b-system-architecture-diagram)
- [C. Database Entity Relationship Diagram](#c-database-entity-relationship-diagram)
- [D. Table Definitions and Relationships](#d-table-definitions-and-relationships)
- [E. Authentication and Security Model](#e-authentication-and-security-model)
- [F. User Journeys](#f-user-journeys)
- [G. Screen-by-Screen UI/UX Specification](#g-screen-by-screen-uiux-specification)
- [H. Responsive Navigation Design](#h-responsive-navigation-design)
- [I. Reusable Component Inventory](#i-reusable-component-inventory)
- [J. Product Scraping Architecture](#j-product-scraping-architecture)
- [K. Standard Scraping Adapter Interface](#k-standard-scraping-adapter-interface)
- [L. API Endpoint and Data-Flow Plan](#l-api-endpoint-and-data-flow-plan)
- [M. Real-Time Synchronization Strategy](#m-real-time-synchronization-strategy)
- [N. PWA and Offline Synchronization Strategy](#n-pwa-and-offline-synchronization-strategy)
- [O. Deployment Architecture](#o-deployment-architecture)
- [P. Testing Strategy](#p-testing-strategy)
- [Q. Development Phases and Acceptance Criteria](#q-development-phases-and-acceptance-criteria)
- [R. Environment Variable Requirements](#r-environment-variable-requirements)
- [S. Risks, Assumptions and Technical Decisions](#s-risks-assumptions-and-technical-decisions)

---

## A. System Architecture

### A.1 Architectural Pattern

**Monorepo with Separated Services**

The application uses a pragmatic monorepo structure with clearly separated concerns:

```
smart-shopping/
├── src/              → Frontend application (React + TypeScript)
├── supabase/         → Database migrations, RLS policies, seeds
├── workers/          → Scraping service (independent Node.js service)
├── public/           → Static assets, PWA manifest, icons
├── docs/             → Documentation
└── tests/            → Test suites
```

### A.2 Architecture Justifications

| Decision | Justification |
|----------|--------------|
| React SPA (not Next.js SSR) | Product catalogue is primarily client-consumed with server-side data fetching via Supabase. SSR adds complexity without proportional benefit for this use case. Supabase handles server-side operations. |
| Supabase over custom backend | Eliminates need for separate API server. Auth, Realtime, Storage, and PostgreSQL in one managed platform. Reduces DevOps overhead significantly. |
| Separate scraping workers | Scraping is CPU/memory intensive and has different scaling requirements. Running on Render allows independent scaling without affecting frontend. |
| Canonical product + store listings | Prevents data duplication while enabling price comparison. Products can exist across multiple stores without creating duplicate entries. |
| Price snapshots on list items | Prevents silent price changes in existing shopping lists. Users see both the price when they added the item and the current catalogue price. |
| BHD with 3 decimal places | Bahraini Dinar uses 3 decimal places (fils). Using NUMERIC(10,3) ensures precision without floating-point errors. |
| Internal sharing only (v1) | Eliminates security risks of public links. Both users have verified accounts. Simpler permission model. |
| Offline-first for shopping mode | Shoppers in supermarkets may have poor connectivity. Shopping lists must work offline and sync when reconnected. |

### A.3 Data Flow Overview

```
User → Frontend (React) → Supabase Client → Supabase (Auth/DB/Realtime/Storage)
                                              ↕
                              Scraping Workers (Render) → External Websites
                                              ↓
                                    Product Catalogue (PostgreSQL)
```

### A.4 Key Architectural Principles

1. **Single Source of Truth**: PostgreSQL is the authoritative data store
2. **Server-Side Authorization**: All permission checks via RLS + server-side validation
3. **Eventual Consistency for Catalogue**: Product data may be slightly stale; freshness indicators show data age
4. **Optimistic UI with Rollback**: Shopping list updates are optimistic with server confirmation
5. **Defensive Scraping**: Failed scrapes never destroy existing data
6. **Mobile-First Design**: All screens designed for mobile first, then enhanced for desktop

---

## B. System Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              CLIENT LAYER                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                    React SPA (Vercel)                                │    │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────────┐  │    │
│  │  │ Auth     │ │Catalogue │ │ Shopping │ │   Shopper Mode       │  │    │
│  │  │ Module   │ │ Module   │ │ Lists    │ │   (Mobile-first)     │  │    │
│  │  └──────────┘ └──────────┘ └──────────┘ └──────────────────────┘  │    │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────────┐  │    │
│  │  │ Admin    │ │ Notifi-  │ │ PWA      │ │   Offline            │  │    │
│  │  │ Panel    │ │ cations  │ │ Service  │ │   Cache (IndexedDB)  │  │    │
│  │  └──────────┘ └──────────┘ │ Worker   │ └──────────────────────┘  │    │
│  │                             └──────────┘                           │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
│                              │                                               │
│                    Supabase JS Client                                        │
│              (Auth, Database, Realtime, Storage)                             │
└──────────────────────────────┬──────────────────────────────────────────────┘
                               │
┌──────────────────────────────┼──────────────────────────────────────────────┐
│                     SUPABASE PLATFORM                                       │
├──────────────────────────────┼──────────────────────────────────────────────┤
│                              │                                               │
│  ┌──────────┐  ┌─────────────┴───┐  ┌──────────┐  ┌──────────────────┐    │
│  │  Auth    │  │   PostgreSQL    │  │ Realtime │  │    Storage       │    │
│  │  Service │  │   Database      │  │ Service  │  │  (Product Images)│    │
│  │          │  │                 │  │          │  │                  │    │
│  │ - JWT    │  │ - Products      │  │ - Lists  │  │ - product-images │    │
│  │ - RLS    │  │ - Users         │  │ - Items  │  │ - avatars        │    │
│  │ - OAuth  │  │ - Prices        │  │ - Notifs │  │                  │    │
│  │ - MFA    │  │ - RLS Policies  │  │          │  │                  │    │
│  └──────────┘  └─────────────────┘  └──────────┘  └──────────────────┘    │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
                               │
                               │ REST API
                               │
┌──────────────────────────────┼──────────────────────────────────────────────┐
│                   SCRAPING SERVICE (Render)                                  │
├──────────────────────────────┼──────────────────────────────────────────────┤
│                              │                                               │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                    Scraper Worker                                    │    │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────────┐  │    │
│  │  │ Adapter  │ │ Adapter  │ │ Adapter  │ │   Adapter Manager    │  │    │
│  │  │ Store A  │ │ Store B  │ │ Store C  │ │   (Scheduling)       │  │    │
│  │  └──────────┘ └──────────┘ └──────────┘ └──────────────────────┘  │    │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐                          │    │
│  │  │ Normal-  │ │ Dedup    │ │ Error    │                          │    │
│  │  │ izer     │ │ Engine   │ │ Handler  │                          │    │
│  │  └──────────┘ └──────────┘ └──────────┘                          │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
│                              │                                               │
│              Writes to Supabase via Service Role Key                         │
└──────────────────────────────┬──────────────────────────────────────────────┘
                               │
                    ┌──────────┴──────────┐
                    │  External Websites   │
                    │  (Bahrain Stores)    │
                    │  - URLs TBD          │
                    └─────────────────────┘
```

---

## C. Database Entity Relationship Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              USERS DOMAIN                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────┐       ┌─────────────────┐                              │
│  │   auth.users    │       │    profiles      │                              │
│  │  (Supabase)     │──1:1──│                 │                              │
│  │                 │       │  id (UUID, FK)  │                              │
│  │  id (UUID, PK)  │       │  email          │                              │
│  │  email          │       │  username       │                              │
│  │  created_at     │       │  display_name   │                              │
│  └─────────────────┘       │  avatar_url     │                              │
│                            │  role           │                              │
│                            │  is_active      │                              │
│                            │  created_at     │                              │
│                            │  updated_at     │                              │
│                            └────────┬────────┘                              │
│                                     │                                        │
│                            ┌────────┴────────┐                              │
│                            │  notifications   │                              │
│                            │                 │                              │
│                            │  id (UUID, PK)  │                              │
│                            │  user_id (FK)   │                              │
│                            │  type           │                              │
│                            │  title          │                              │
│                            │  message        │                              │
│                            │  data (JSONB)   │                              │
│                            │  is_read        │                              │
│                            │  created_at     │                              │
│                            └─────────────────┘                              │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                           CATALOGUE DOMAIN                                   │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────────┐                                                    │
│  │  product_categories │                                                    │
│  │                     │                                                    │
│  │  id (UUID, PK)     │◄───┐                                               │
│  │  name              │    │                                               │
│  │  name_ar           │    │                                               │
│  │  slug              │    │                                               │
│  │  parent_id (FK)    │────┘ (self-referencing)                           │
│  │  icon              │                                                    │
│  │  sort_order        │                                                    │
│  │  created_at        │                                                    │
│  └─────────────────────┘                                                    │
│           │                                                                 │
│           │ 1:N                                                             │
│           ▼                                                                 │
│  ┌─────────────────────┐       ┌─────────────────────┐                     │
│  │     products        │       │  product_variants    │                     │
│  │  (Canonical)        │──1:N──│                     │                     │
│  │                     │       │  id (UUID, PK)      │                     │
│  │  id (UUID, PK)     │       │  product_id (FK)    │                     │
│  │  name              │       │  name               │                     │
│  │  name_ar           │       │  size_weight        │                     │
│  │  brand             │       │  color_flavor       │                     │
│  │  category_id (FK)  │       │  barcode            │                     │
│  │  description       │       │  sku                │                     │
│  │  description_ar    │       │  additional_attrs   │                     │
│  │  base_image_url    │       │  created_at         │                     │
│  │  is_active         │       └─────────────────────┘                     │
│  │  created_at        │                                                    │
│  │  updated_at        │       ┌─────────────────────┐                     │
│  └─────────┬───────────┘       │   product_sources   │                     │
│            │                   │                     │                     │
│            │ 1:N               │  id (UUID, PK)      │                     │
│            ▼                   │  name               │                     │
│  ┌─────────────────────┐       │  base_url           │                     │
│  │   source_products   │       │  adapter_type       │                     │
│  │  (Store Listings)   │       │  is_enabled         │                     │
│  │                     │       │  scrape_frequency   │                     │
│  │  id (UUID, PK)     │       │  rate_limit_ms      │                     │
│  │  product_id (FK)    │       │  last_sync_at       │                     │
│  │  source_id (FK)     │       │  status             │                     │
│  │  variant_id (FK)    │       │  config (JSONB)     │                     │
│  │  source_product_id  │       │  created_at         │                     │
│  │  current_price      │       └──────────┬──────────┘                     │
│  │  original_price     │                  │                                 │
│  │  currency           │                  │ 1:N                             │
│  │  discount_pct       │                  ▼                                 │
│  │  availability       │       ┌─────────────────────┐                     │
│  │  product_url        │       │   source_products    │                     │
│  │  image_url          │       │  (see above)         │                     │
│  │  is_available       │       └──────────┬──────────┘                     │
│  │  last_verified_at   │                  │                                 │
│  │  last_success_at    │                  │ 1:N                             │
│  │  created_at         │                  ▼                                 │
│  │  updated_at         │       ┌─────────────────────┐                     │
│  │  UNIQUE(product_id,  │       │   price_history     │                     │
│  │   source_id,         │       │                     │                     │
│  │   variant_id)        │       │  id (UUID, PK)      │                     │
│  └─────────────────────┘       │  source_product_id  │                     │
│                                │  price              │                     │
│                                │  original_price     │                     │
│                                │  availability       │                     │
│                                │  recorded_at        │                     │
│                                └─────────────────────┘                     │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                          SCRAPING DOMAIN                                     │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────────┐       ┌─────────────────────┐                     │
│  │   scraping_jobs     │──1:N──│   scraping_logs     │                     │
│  │                     │       │                     │                     │
│  │  id (UUID, PK)     │       │  id (UUID, PK)      │                     │
│  │  source_id (FK)     │       │  job_id (FK)        │                     │
│  │  status             │       │  level              │                     │
│  │  started_at         │       │  message            │                     │
│  │  completed_at       │       │  details (JSONB)    │                     │
│  │  products_found     │       │  created_at         │                     │
│  │  products_added     │       └─────────────────────┘                     │
│  │  products_updated   │                                                    │
│  │  products_errored   │                                                    │
│  │  error_message      │                                                    │
│  │  created_at         │                                                    │
│  └─────────────────────┘                                                    │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                         SHOPPING DOMAIN                                      │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────────┐                                                    │
│  │  shopping_lists     │                                                    │
│  │                     │                                                    │
│  │  id (UUID, PK)     │◄───┐                                               │
│  │  owner_id (FK)      │    │                                               │
│  │  name               │    │                                               │
│  │  description        │    │                                               │
│  │  status             │    │                                               │
│  │  estimated_total    │    │                                               │
│  │  actual_total       │    │                                               │
│  │  is_template        │    │                                               │
│  │  archived_at        │    │                                               │
│  │  completed_at       │    │                                               │
│  │  created_at         │    │                                               │
│  │  updated_at         │    │                                               │
│  └─────────┬───────────┘    │                                               │
│            │                │                                               │
│     ┌──────┴──────┐         │                                               │
│     │             │         │                                               │
│     ▼             ▼         │                                               │
│  ┌────────────┐ ┌─────────────────┐                                        │
│  │shopping_   │ │shopping_list_   │                                        │
│  │list_       │ │items            │                                        │
│  │members     │ │                 │                                        │
│  │            │ │ id (UUID, PK)  │                                        │
│  │ id (PK)   │ │ list_id (FK)   │──────┐                                  │
│  │ list_id   │ │ product_id (FK)│      │                                  │
│  │  (FK)     │ │ variant_id (FK)│      │ 1:1                              │
│  │ user_id   │ │ custom_name    │      ▼                                  │
│  │  (FK)     │ │ quantity       │ ┌─────────────────┐                     │
│  │ role      │ │ unit           │ │item_price_       │                     │
│  │ assigned_ │ │ preferred_     │ │snapshots         │                     │
│  │  by (FK)  │ │  store_id (FK)│ │                 │                     │
│  │ status    │ │ preferred_brand│ │ id (UUID, PK)   │                     │
│  │ accepted_ │ │ max_price      │ │ item_id (FK)     │                     │
│  │  at       │ │ notes          │ │ estimated_price  │                     │
│  │ created_at│ │ sort_order     │ │ estimated_at     │                     │
│  └────────────┘ │ category_sort  │ │ current_price    │                     │
│                 │ status         │ └─────────────────┘                     │
│                 │ purchased_qty  │                                         │
│                 │ actual_price   │       ┌─────────────────┐              │
│                 │ actual_qty     │       │item_activity_    │              │
│                 │ replacement    │       │logs              │              │
│                 │ shopper_notes  │       │                 │              │
│                 │ created_at     │       │ id (UUID, PK)   │              │
│                 │ updated_at     │       │ item_id (FK)     │              │
│                 └─────────────────┘       │ user_id (FK)     │              │
│                                          │ action           │              │
│                                          │ details (JSONB)  │              │
│                                          │ created_at       │              │
│                                          └─────────────────┘              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## D. Table Definitions and Relationships

### D.1 User Management Tables

#### `profiles`
```sql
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

-- Indexes
CREATE INDEX idx_profiles_email ON profiles(email);
CREATE INDEX idx_profiles_username ON profiles(username);
```

#### `notifications`
```sql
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

-- Indexes
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
```

### D.2 Product Catalogue Tables

#### `product_categories`
```sql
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
```

#### `products` (Canonical Products)
```sql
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

-- Full-text search index
CREATE INDEX idx_products_name_search ON products USING gin(
  to_tsvector('english', coalesce(name, '') || ' ' || coalesce(brand, ''))
);
CREATE INDEX idx_products_brand ON products(brand);
CREATE INDEX idx_products_category ON products(category_id);
```

#### `product_variants`
```sql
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
```

#### `product_sources`
```sql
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
```

#### `source_products` (Store Listings)
```sql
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
  
  -- Prevent duplicate source records for same product+source+variant
  UNIQUE(product_id, source_id, variant_id, source_product_id)
);

CREATE INDEX idx_source_products_product ON source_products(product_id);
CREATE INDEX idx_source_products_source ON source_products(source_id);
CREATE INDEX idx_source_products_availability ON source_products(is_available);
CREATE INDEX idx_source_products_price ON source_products(current_price);
CREATE INDEX idx_source_products_last_verified ON source_products(last_verified_at);
```

#### `price_history`
```sql
CREATE TABLE price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_product_id UUID NOT NULL REFERENCES source_products(id) ON DELETE CASCADE,
  price NUMERIC(10, 3) NOT NULL,
  original_price NUMERIC(10, 3),
  availability TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_price_history_source_product ON price_history(source_product_id, recorded_at DESC);
```

### D.3 Scraping Tables

#### `scraping_jobs`
```sql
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
```

#### `scraping_logs`
```sql
CREATE TABLE scraping_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES scraping_jobs(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error', 'debug')),
  message TEXT NOT NULL,
  details JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scraping_logs_job ON scraping_logs(job_id, created_at);
```

### D.4 Shopping Tables

#### `shopping_lists`
```sql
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
```

#### `shopping_list_members`
```sql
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
```

#### `shopping_list_items`
```sql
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
CREATE INDEX idx_list_items_status ON shopping_list_items(status);
```

#### `item_price_snapshots`
```sql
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
```

#### `item_activity_logs`
```sql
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
```

### D.5 Key Relationships Summary

```
auth.users ──1:1──> profiles
profiles ──1:N──> notifications
profiles ──1:N──> shopping_lists (as owner)
profiles ──1:N──> shopping_list_members

product_categories ──1:N──> product_categories (self, parent)
product_categories ──1:N──> products
products ──1:N──> product_variants
products ──1:N──> source_products
product_sources ──1:N──> source_products
source_products ──1:N──> price_history
product_sources ──1:N──> scraping_jobs
scraping_jobs ──1:N──> scraping_logs

shopping_lists ──1:N──> shopping_list_members
shopping_lists ──1:N──> shopping_list_items
shopping_list_items ──1:1──> item_price_snapshots
shopping_list_items ──1:N──> item_activity_logs
shopping_list_items ──N:1──> products
shopping_list_items ──N:1──> product_variants
shopping_list_items ──N:1──> product_sources
```

---

## E. Authentication and Security Model

### E.1 Authentication Flow

```
┌─────────┐     ┌──────────────┐     ┌──────────────┐
│  User   │────>│  Supabase    │────>│  PostgreSQL  │
│  Browser│     │  Auth        │     │  RLS         │
└─────────┘     └──────────────┘     └──────────────┘
     │                 │                    │
     │ 1. Login        │                    │
     │────────────────>│                    │
     │                 │                    │
     │ 2. JWT Token    │                    │
     │<────────────────│                    │
     │                 │                    │
     │ 3. API Request  │                    │
     │   + JWT         │                    │
     │─────────────────────────────────────>│
     │                 │                    │
     │                 │    4. RLS Check    │
     │                 │    (auth.uid())    │
     │                 │───────────────────>│
     │                 │                    │
     │ 5. Authorized   │                    │
     │    Data         │                    │
     │<─────────────────────────────────────│
```

### E.2 Row Level Security Policies

#### Profiles
```sql
-- Users can view all active profiles (for sharing/search)
CREATE POLICY "Users can view active profiles"
ON profiles FOR SELECT
TO authenticated
USING (is_active = true);

-- Users can update their own profile
CREATE POLICY "Users can update own profile"
ON profiles FOR UPDATE
TO authenticated
USING (auth.uid() = id);

-- Only admins can change roles
CREATE POLICY "Admins can update roles"
ON profiles FOR UPDATE
TO authenticated
USING (
  auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin')
);
```

#### Shopping Lists
```sql
-- Owner can manage their lists
CREATE POLICY "Owners manage own lists"
ON shopping_lists FOR ALL
TO authenticated
USING (
  owner_id = auth.uid()
  OR id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid() AND status = 'accepted'
  )
);

-- Members can view assigned lists
CREATE POLICY "Members view assigned lists"
ON shopping_lists FOR SELECT
TO authenticated
USING (
  owner_id = auth.uid()
  OR id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid()
  )
);
```

#### Shopping List Items
```sql
-- Anyone with list access can view items
CREATE POLICY "List members view items"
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

-- Only owner/planner can add/edit items
CREATE POLICY "Planners manage items"
ON shopping_list_items FOR INSERT
TO authenticated
USING (
  list_id IN (
    SELECT id FROM shopping_lists WHERE owner_id = auth.uid()
  )
);

-- Shoppers can update purchase status
CREATE POLICY "Shoppers update purchase status"
ON shopping_list_items FOR UPDATE
TO authenticated
USING (
  list_id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid() 
    AND role = 'shopper' 
    AND status = 'accepted'
  )
  OR list_id IN (
    SELECT id FROM shopping_lists WHERE owner_id = auth.uid()
  )
);
```

#### Product Catalogue (Public Read)
```sql
-- All authenticated users can read products
CREATE POLICY "Authenticated users read products"
ON products FOR SELECT
TO authenticated
USING (is_active = true);

CREATE POLICY "Authenticated users read source_products"
ON source_products FOR SELECT
TO authenticated
USING (true);

-- Only service role (scraper) can write products
-- (No INSERT/UPDATE policies for authenticated users)
```

### E.3 Authorization Matrix

| Action | Owner/Planner | Shopper | Admin | Unauthenticated |
|--------|:---:|:---:|:---:|:---:|
| Browse catalogue | ✅ | ✅ | ✅ | ❌ |
| Create shopping list | ✅ | ✅ | ✅ | ❌ |
| Edit own list | ✅ | ❌ | ✅ | ❌ |
| View assigned list | ✅ | ✅ | ✅ | ❌ |
| Mark items purchased | ❌ | ✅ | ✅ | ❌ |
| Enter actual prices | ❌ | ✅ | ✅ | ❌ |
| Assign shoppers | ✅ | ❌ | ✅ | ❌ |
| Manage sources | ❌ | ❌ | ✅ | ❌ |
| View scraping status | ❌ | ❌ | ✅ | ❌ |
| Manage categories | ❌ | ❌ | ✅ | ❌ |

### E.4 Security Measures

1. **JWT Authentication**: All API calls require valid Supabase JWT
2. **RLS Enforcement**: Every table has RLS enabled
3. **Service Role Isolation**: Scraper uses service role key; never exposed to client
4. **Input Validation**: All inputs validated server-side before database operations
5. **Rate Limiting**: Supabase edge functions have rate limits; scraper respects source rate limits
6. **CORS**: Restricted to application domain
7. **Environment Variables**: Secrets never committed; .env in .gitignore
8. **Audit Logging**: All significant actions logged in item_activity_logs
9. **Email Verification**: Required for new registrations
10. **Password Policy**: Minimum 8 characters via Supabase Auth settings

---

## F. User Journeys

### F.1 User 1 (Planner) Journey

```
┌──────────┐    ┌──────────┐    ┌──────────────┐    ┌──────────────┐
│ Register │───>│  Login   │───>│  Dashboard   │───>│  Browse      │
│ / Login  │    │          │    │              │    │  Catalogue   │
└──────────┘    └──────────┘    └──────────────┘    └──────┬───────┘
                                                            │
                          ┌─────────────────────────────────┘
                          ▼
                   ┌──────────────┐    ┌──────────────┐    ┌──────────────┐
                   │   Search /   │───>│   Product    │───>│  Compare     │
                   │   Filter     │    │   Details    │    │  Prices      │
                   └──────────────┘    └──────┬───────┘    └──────┬───────┘
                                              │                    │
                                              └────────┬───────────┘
                                                       ▼
                                                ┌──────────────┐
                                                │  Add to      │
                                                │  Shopping    │
                                                │  List        │
                                                └──────┬───────┘
                                                       │
                          ┌────────────────────────────┘
                          ▼
                   ┌──────────────┐    ┌──────────────┐    ┌──────────────┐
                   │  Configure   │───>│  Set Qty,    │───>│  Review &    │
                   │  List Name   │    │  Store, Max  │    │  Save List   │
                   │              │    │  Price       │    │              │
                   └──────────────┘    └──────────────┘    └──────┬───────┘
                                                                  │
                                                                  ▼
                                                           ┌──────────────┐
                                                           │  Share /     │
                                                           │  Assign to   │
                                                           │  Shopper     │
                                                           └──────┬───────┘
                                                                  │
                                                                  ▼
                                                           ┌──────────────┐
                                                           │  Monitor     │
                                                           │  Progress    │
                                                           │  (Real-time) │
                                                           └──────┬───────┘
                                                                  │
                                                                  ▼
                                                           ┌──────────────┐
                                                           │  Review      │
                                                           │  Summary &   │
                                                           │  Final Cost  │
                                                           └──────────────┘
```

### F.2 User 2 (Shopper) Journey

```
┌──────────┐    ┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│ Register │───>│  Receive     │───>│  Accept /    │───>│  Open        │
│ / Login  │    │  Notification│    │  Reject      │    │  Shopper     │
│          │    │              │    │              │    │  Mode        │
└──────────┘    └──────────────┘    └──────────────┘    └──────┬───────┘
                                                                │
                                                                ▼
                                                         ┌──────────────┐
                                                         │  View Items  │
                                                         │  (Grouped    │
                                                         │  by Category)│
                                                         └──────┬───────┘
                                                                │
                          ┌─────────────────────────────────────┘
                          ▼
                   ┌──────────────┐    ┌──────────────┐    ┌──────────────┐
                   │  Find Product│───>│  Mark as     │───>│  Enter       │
                   │  in Store    │    │  Purchased   │    │  Actual      │
                   │              │    │              │    │  Price/Qty   │
                   └──────────────┘    └──────┬───────┘    └──────┬───────┘
                                              │                    │
                           ┌──────────────────┼────────────────────┘
                           │                  │
                           ▼                  ▼
                    ┌──────────────┐   ┌──────────────┐
                    │  Not Found?  │   │  Continue    │
                    │  Mark Un-    │   │  to Next     │
                    │  available   │   │  Item        │
                    └──────┬───────┘   └──────┬───────┘
                           │                  │
                           ▼                  │
                    ┌──────────────┐          │
                    │  Suggest     │          │
                    │  Replacement │──────────┘
                    └──────────────┘
                           │
                           ▼
                    ┌──────────────┐    ┌──────────────┐
                    │  View        │───>│  Shopping    │
                    │  Summary     │    │  Complete    │
                    └──────────────┘    └──────────────┘
```

### F.3 Complete End-to-End Scenario

1. **User 1 registers** → Email verification → Profile created
2. **User 2 registers** → Email verification → Profile created
3. **User 1 logs in** → JWT token issued → Dashboard displayed
4. **User 1 searches catalogue** → Full-text search → Results with filters
5. **User 1 selects products** → Views details → Compares prices across stores
6. **User 1 creates shopping list** → Sets name, description → Status: draft
7. **User 1 adds products** → Sets quantities, preferred stores, max prices → Price snapshots created
8. **User 1 assigns to User 2** → Searches by email → Sends assignment → Notification created
9. **User 2 receives notification** → In-app notification → "Weekly Groceries assigned to you"
10. **User 2 accepts assignment** → List appears in "Shared With Me" → Status: active
11. **User 2 opens Shopper Mode** → Mobile-first interface → Items grouped by category
12. **User 2 marks products purchased** → Enters actual price and quantity → Real-time update
13. **User 1 sees updates immediately** → Supabase Realtime → Progress bar updates
14. **All items processed** → List status: completed → Summary generated
15. **Both users review summary** → Estimated vs actual spending → Item-by-item breakdown

---

## G. Screen-by-Screen UI/UX Specification

### G.1 Authentication Screens

#### G.1.1 Login Screen
- **Layout**: Centered card on clean background
- **Elements**: Email input, Password input, "Remember me" checkbox, Login button, "Forgot password?" link, "Create account" link
- **States**: Loading, Error (invalid credentials), Success (redirect)
- **Validation**: Email format, password minimum length

#### G.1.2 Registration Screen
- **Layout**: Centered card
- **Elements**: Display name, Username, Email, Password, Confirm password, Register button, "Already have account?" link
- **Validation**: All fields required, email format, password strength, username uniqueness check

#### G.1.3 Forgot Password Screen
- **Layout**: Centered card
- **Elements**: Email input, Submit button, "Back to login" link
- **Feedback**: "Check your email for reset instructions"

### G.2 Dashboard

#### G.2.1 Dashboard Screen
- **Layout**: 
  - Desktop: Sidebar + main content with card grid
  - Mobile: Header + scrollable cards + bottom nav
- **Sections**:
  1. **Welcome header**: "Good morning, [Name]" + date
  2. **Quick actions**: "Create List" button, "Browse Products" button
  3. **Active Lists**: Cards showing in-progress lists with progress bars
  4. **Shared Lists**: Lists assigned to user or shared by user
  5. **Recent Activity**: Last 5 actions
  6. **Quick Stats**: Total lists, total spent this month, items purchased
- **States**: Loading skeleton, Empty state ("Create your first shopping list"), Error state

### G.3 Product Catalogue

#### G.3.1 Product Catalogue Screen
- **Layout**:
  - Desktop: Sidebar filters + product grid
  - Mobile: Collapsible filter drawer + product grid (2 columns)
- **Elements**:
  - Search bar (debounced, full-text)
  - Filter panel: Category, Brand, Store, Price range, Availability, Discounts
  - Sort dropdown: Price (low/high), Latest, Alphabetical, Recently added
  - Product grid with ProductCard components
  - Pagination or infinite scroll
- **States**: Loading skeletons, Empty results, Error, No filters match

#### G.3.2 Product Details Screen
- **Layout**: Full-width content
- **Elements**:
  - Product image gallery
  - Product name, brand, category
  - Description
  - Variants selector (size, flavor)
  - Store listings table (price comparison)
  - Price history chart (if available)
  - "Add to Shopping List" button
  - Freshness indicator (last updated)
- **States**: Loading, Product not found, No store listings

#### G.3.3 Product Comparison Screen
- **Layout**: Horizontal scrollable comparison cards
- **Elements**:
  - Same product across multiple stores
  - Price comparison
  - Availability per store
  - Store badges
  - "Add from [Store]" buttons

### G.4 Shopping Lists

#### G.4.1 My Shopping Lists Screen
- **Layout**: Card grid
- **Elements**:
  - "Create New List" FAB/button
  - List cards: name, status badge, item count, estimated total, progress bar
  - Filter tabs: All, Draft, Active, Completed, Archived, Templates
  - Sort: Recent, Name, Status
- **States**: Empty ("No shopping lists yet"), Loading

#### G.4.2 Create/Edit Shopping List Screen
- **Layout**: Form layout
- **Elements**:
  - List name input
  - Description textarea
  - Template selection (optional)
  - Save/Discard buttons
- **Validation**: Name required

#### G.4.3 Shopping List Details Screen
- **Layout**:
  - Desktop: Two-column (items + summary panel)
  - Mobile: Full-width with sticky summary
- **Elements**:
  - Header: List name, status, member avatars
  - Action bar: "Add Product", "Share", "Start Shopping", "Duplicate"
  - Items list: grouped by category, sortable
  - Each item: image, name, quantity, preferred store, estimated price, status
  - Summary panel: estimated total, actual total, progress, item counts
  - Share panel: assigned shoppers, their status
- **States**: Empty list, Loading, Shopping in progress

#### G.4.4 Share Shopping List Screen
- **Layout**: Modal or dedicated screen
- **Elements**:
  - Search users by email/username
  - User results with "Assign as Shopper" button
  - Current members list with role badges
  - Remove member option (owner only)
- **States**: No users found, Already assigned

### G.5 Shopper Mode

#### G.5.1 Shopper Mode Screen (Full-screen, mobile-first)
- **Layout**: Full-screen, large touch targets
- **Header**:
  - List name
  - Progress bar (X of Y items)
  - Back button
- **Content**:
  - Category sections (collapsible)
  - ShopperProductCard for each item:
    - Large product image
    - Product name (large font)
    - Requested quantity + unit
    - Preferred brand/store
    - Estimated price
    - Notes
    - Status buttons: ✅ Purchased | ❌ Unavailable | 🔄 Substitute | ⏭️ Skip
  - Sticky bottom: Running total, completed count
- **Purchase Dialog** (when marking purchased):
  - Actual quantity input
  - Actual price input (BHD, 3 decimals)
  - Replacement text (if substitute)
  - Note input
  - Confirm button
- **States**: All items complete, Offline indicator, Sync pending

#### G.5.2 Shopping Summary Screen
- **Layout**: Scrollable summary
- **Elements**:
  - Total estimated vs actual
  - Savings/difference
  - Item-by-item breakdown
  - Unavailable items list
  - Substitutions list
  - Shopping notes
  - "Share Summary" option

### G.6 Shared With Me

#### G.6.1 Shared With Me Screen
- **Layout**: Card list
- **Elements**:
  - Pending assignments (accept/reject)
  - Active shared lists with progress
  - Completed shared lists
  - Each card: list name, owner name, status, progress

### G.7 Notifications

#### G.7.1 Notifications Screen
- **Layout**: List view
- **Elements**:
  - Tabs: All, Unread
  - Notification items: icon, title, message, timestamp, read indicator
  - Mark as read (tap), Mark all as read
  - Navigate to relevant screen on tap

### G.8 Administration

#### G.8.1 Admin Dashboard
- **Elements**:
  - System stats: total products, sources, active users
  - Source status cards
  - Recent scraping jobs
  - Quick actions: "Run All Scrapers", "Add Source"

#### G.8.2 Product Source Management
- **Elements**:
  - Source list with status indicators
  - Add source form: name, URL, adapter type, frequency, rate limit
  - Edit source configuration
  - Enable/disable toggle
  - Last sync time, status

#### G.8.3 Scraping Monitoring
- **Elements**:
  - Active jobs with progress
  - Job history table
  - Error logs
  - Manual trigger button
  - Real-time job status updates

#### G.8.4 Product Management (Admin)
- **Elements**:
  - Product table with search/filter
  - Edit product details
  - Merge duplicates
  - Category management
  - Bulk operations

#### G.8.5 Price History
- **Elements**:
  - Product selector
  - Price chart over time
  - Source comparison
  - Anomaly detection indicators

### G.9 Settings & Profile

#### G.9.1 Profile Screen
- **Elements**: Avatar, Display name, Username, Email, Change password

#### G.9.2 Settings Screen
- **Elements**: Notification preferences, Theme (future), Language (future Arabic), Timezone display, About, Logout

---

## H. Responsive Navigation Design

### H.1 Desktop Layout (≥1024px)

```
┌─────────────────────────────────────────────────────────────────┐
│  ┌─────────┐  ┌──────────────────────────────────────────────┐  │
│  │ Logo    │  │  Header (Search, Notifications, Avatar)      │  │
│  ├─────────┤  ├──────────────────────────────────────────────┤  │
│  │         │  │                                              │  │
│  │ Sidebar │  │  Main Content Area                           │  │
│  │         │  │                                              │  │
│  │ • Dash  │  │  (Varies by screen)                          │  │
│  │ • Cat.  │  │                                              │  │
│  │ • Lists │  │                                              │  │
│  │ • Shared│  │                                              │  │
│  │ • Hist. │  │                                              │  │
│  │ • Notif │  │                                              │  │
│  │ • Profile│ │                                              │  │
│  │ ─────── │  │                                              │  │
│  │ • Admin │  │                                              │  │
│  │  (if)   │  │                                              │  │
│  └─────────┘  └──────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

### H.2 Tablet Layout (768px–1023px)

```
┌─────────────────────────────────────────────────────────┐
│  Header (Menu ☰ | Search | Notifications | Avatar)     │
├─────────────────────────────────────────────────────────┤
│                                                          │
│  Main Content Area                                       │
│  (Collapsible sidebar as drawer)                         │
│                                                          │
├─────────────────────────────────────────────────────────┤
│  Bottom Navigation (Dashboard | Catalogue | Lists | More)│
└─────────────────────────────────────────────────────────┘
```

### H.3 Mobile Layout (<768px)

```
┌─────────────────────────┐
│ ☰  Smart Shopping  🔔 👤│  ← Compact header
├─────────────────────────┤
│                          │
│  Main Content Area       │
│  (Full width)            │
│                          │
│                          │
│                          │
├─────────────────────────┤
│ 🏠  🛒  📋  👤          │  ← Bottom navigation
│ Home Cat. Lists Profile │
└─────────────────────────┘
```

### H.4 Navigation Items

| Item | Icon | Desktop | Mobile | Admin Only |
|------|------|---------|--------|------------|
| Dashboard | LayoutDashboard | Sidebar | Bottom nav | No |
| Catalogue | ShoppingCart | Sidebar | Bottom nav | No |
| My Lists | ListChecks | Sidebar | Bottom nav | No |
| Shared With Me | Users | Sidebar | "More" menu | No |
| History | Clock | Sidebar | "More" menu | No |
| Notifications | Bell | Header icon | Header icon | No |
| Profile | User | Sidebar | Bottom nav | No |
| Admin | Shield | Sidebar (bottom) | "More" menu | Yes |

### H.5 Shopper Mode Navigation

When in shopper mode, navigation is completely replaced:
```
┌─────────────────────────┐
│ ← Weekly Groceries  5/12│  ← Minimal header with progress
├─────────────────────────┤
│                          │
│  [Category: Dairy]       │
│  ┌─────────────────────┐│
│  │ 🥛 Almarai Milk 1L  ││
│  │ Qty: 2 | ~BHD 0.650 ││
│  │ [✅] [❌] [🔄] [⏭️]  ││
│  └─────────────────────┘│
│  ┌─────────────────────┐│
│  │ 🧀 Kraft Cheese     ││
│  │ Qty: 1 | ~BHD 1.200 ││
│  │ [✅] [❌] [🔄] [⏭️]  ││
│  └─────────────────────┘│
│                          │
├─────────────────────────┤
│ Total: BHD 0.000 | 5/12 │  ← Sticky summary
└─────────────────────────┘
```

---

## I. Reusable Component Inventory

### I.1 Layout Components

| Component | Description | Props |
|-----------|-------------|-------|
| `AppSidebar` | Desktop sidebar navigation | `items`, `activeItem`, `isAdmin` |
| `MobileNavigation` | Bottom tab bar | `activeTab`, `unreadCount` |
| `AppHeader` | Top header with search, notifications | `title`, `showSearch`, `showBack` |
| `PageLayout` | Wrapper for consistent page structure | `title`, `actions`, `children` |
| `ContentContainer` | Max-width centered container | `size` (sm, md, lg, full) |

### I.2 Catalogue Components

| Component | Description | Props |
|-----------|-------------|-------|
| `SearchBar` | Debounced search input with filters | `value`, `onChange`, `placeholder`, `filters` |
| `ProductCard` | Product display card | `product`, `onAddToList`, `showStore` |
| `ProductGrid` | Responsive grid of ProductCards | `products`, `loading`, `columns` |
| `ProductFilters` | Filter panel (sidebar/drawer) | `categories`, `brands`, `stores`, `onChange` |
| `ProductComparison` | Side-by-side price comparison | `listings`, `onSelect` |
| `ProductPrice` | Price display with discount | `current`, `original`, `currency` |
| `StoreBadge` | Store name badge | `storeName`, `size` |
| `FreshnessIndicator` | Data freshness indicator | `lastUpdated`, `threshold` |
| `ProductImage` | Optimized product image | `src`, `alt`, `fallback` |
| `VariantSelector` | Product variant picker | `variants`, `selected`, `onChange` |

### I.3 Shopping List Components

| Component | Description | Props |
|-----------|-------------|-------|
| `ShoppingListCard` | List summary card | `list`, `progress`, `onClick` |
| `ShoppingListItem` | Item in a shopping list | `item`, `onEdit`, `onRemove`, `editable` |
| `ShoppingProgress` | Progress bar with stats | `total`, `purchased`, `unavailable` |
| `QuantitySelector` | Quantity input with unit | `value`, `unit`, `onChange` |
| `ItemListSummary` | List totals and counts | `items`, `estimatedTotal`, `actualTotal` |
| `UserAssignment` | User assignment display | `user`, `role`, `status`, `onRemove` |
| `ShareDialog` | Share list with user dialog | `listId`, `onClose` |

### I.4 Shopper Mode Components

| Component | Description | Props |
|-----------|-------------|-------|
| `ShopperProductCard` | Large touch-friendly product card | `item`, `onStatusChange`, `onPurchase` |
| `PurchaseStatus` | Status badge/buttons | `status`, `onChange` |
| `ActualPriceInput` | Price entry for purchased items | `value`, `currency`, `onChange` |
| `ShopperHeader` | Shopper mode header | `listName`, `progress`, `onBack` |
| `ShopperSummary` | Sticky bottom summary | `total`, `completed`, `remaining` |
| `CategorySection` | Collapsible category group | `category`, `items`, `defaultOpen` |

### I.5 Notification Components

| Component | Description | Props |
|-----------|-------------|-------|
| `NotificationCenter` | Notification dropdown/panel | `notifications`, `onMarkRead` |
| `NotificationItem` | Single notification | `notification`, `onClick` |
| `NotificationBadge` | Unread count badge | `count` |

### I.6 Common Components

| Component | Description | Props |
|-----------|-------------|-------|
| `EmptyState` | Empty data placeholder | `icon`, `title`, `description`, `action` |
| `LoadingSkeleton` | Loading placeholder | `lines`, `type` (card, list, grid) |
| `ErrorState` | Error display | `message`, `onRetry` |
| `ConfirmationDialog` | Confirm action dialog | `title`, `message`, `onConfirm`, `onCancel` |
| `UserAvatar` | User avatar with fallback | `user`, `size` |
| `StatusBadge` | Status indicator badge | `status`, `variant` |
| `CurrencyDisplay` | BHD formatted display | `amount`, `showDecimals` |
| `AdminDataTable` | Admin data table | `columns`, `data`, `pagination` |
| `OfflineIndicator` | Online/offline status | `isOnline`, `pendingSync` |
| `SyncStatus` | Sync state display | `status`, `lastSync` |

### I.7 Form Components (via shadcn/ui)

Using shadcn/ui primitives:
- `Button`, `Input`, `Textarea`, `Select`, `Checkbox`
- `Dialog`, `Sheet`, `DropdownMenu`, `Popover`
- `Toast`, `Alert`, `Badge`, `Avatar`
- `Table`, `Tabs`, `Accordion`, `Collapsible`
- `Progress`, `Separator`, `Skeleton`
- `Form`, `Label`, `Switch`, `Slider`

---

## J. Product Scraping Architecture

### J.1 Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    SCRAPER WORKER (Render)                    │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │               ADAPTER MANAGER                         │   │
│  │  • Reads product_sources from database               │   │
│  │  • Schedules jobs based on frequency                 │   │
│  │  • Manages concurrent adapter execution              │   │
│  │  • Handles retries and error reporting               │   │
│  └──────────────────────┬───────────────────────────────┘   │
│                         │                                    │
│         ┌───────────────┼───────────────┐                   │
│         ▼               ▼               ▼                   │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐          │
│  │  Adapter A  │ │  Adapter B  │ │  Adapter C  │  ...     │
│  │  (Store A)  │ │  (Store B)  │ │  (Store C)  │          │
│  │             │ │             │ │             │           │
│  │ • fetch()   │ │ • fetch()   │ │ • fetch()   │          │
│  │ • parse()   │ │ • parse()   │ │ • parse()   │          │
│  │ • normalize │ │ • normalize │ │ • normalize │          │
│  │ • validate  │ │ • validate  │ │ • validate  │          │
│  └──────┬──────┘ └──────┬──────┘ └──────┬──────┘          │
│         │               │               │                   │
│         └───────────────┼───────────────┘                   │
│                         ▼                                    │
│  ┌──────────────────────────────────────────────────────┐   │
│  │              DATA PROCESSING PIPELINE                 │   │
│  │  1. Normalize → Standard product format              │   │
│  │  2. Deduplicate → Match existing products            │   │
│  │  3. Validate → Price, availability checks            │   │
│  │  4. Upsert → Insert new / Update existing            │   │
│  │  5. Price History → Record price changes             │   │
│  │  6. Report → Log results, update job status          │   │
│  └──────────────────────────────────────────────────────┘   │
│                         │                                    │
│                         ▼                                    │
│  ┌──────────────────────────────────────────────────────┐   │
│  │           SUPABASE CLIENT (Service Role)              │   │
│  │  • Writes to source_products                         │   │
│  │  • Writes to price_history                           │   │
│  │  • Updates scraping_jobs                             │   │
│  │  • Uploads images to Storage                         │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

### J.2 Adapter Lifecycle

```
1. INITIALIZATION
   ├── Load source configuration from database
   ├── Initialize HTTP client with rate limiting
   ├── Set up error handlers
   └── Create scraping job record

2. EXTRACTION
   ├── Fetch category pages / sitemap
   ├── Paginate through product listings
   ├── Extract product data per page
   ├── Handle pagination (next page, infinite scroll, etc.)
   └── Collect raw product data

3. NORMALIZATION
   ├── Map source fields to standard format
   ├── Clean and standardize product names
   ├── Extract brand, category, size
   ├── Normalize prices to NUMERIC(10,3)
   ├── Download and store product images
   └── Generate normalized product structure

4. DEDUPLICATION
   ├── Match by barcode (if available)
   ├── Match by name + brand + size (fuzzy)
   ├── Match by source_product_id (known mapping)
   ├── Flag uncertain matches for admin review
   └── Link to existing canonical product OR create new

5. VALIDATION
   ├── Verify price is reasonable (not negative, not absurdly high)
   ├── Verify required fields present
   ├── Check image URL accessibility
   └── Flag incomplete data

6. UPSERT
   ├── INSERT new source_products records
   ├── UPDATE existing records (price, availability, last_verified)
   ├── INSERT price_history for changed prices
   ├── DO NOT mark products unavailable on scrape failure
   └── Update last_success_at only on successful completion

7. REPORTING
   ├── Update scraping_job with counts
   ├── Write scraping_logs for errors/warnings
   ├── Update product_sources.last_sync_at
   └── Update product_sources.status
```

### J.3 Error Handling Strategy

| Scenario | Action |
|----------|--------|
| Network timeout | Retry 3x with exponential backoff |
| HTTP 429 (rate limited) | Wait and retry per rate_limit_ms |
| HTTP 403/401 | Mark source as error, notify admin |
| HTTP 500 | Retry 2x, then mark as error |
| Parse error on single product | Log warning, skip product, continue |
| Parse error on entire page | Log error, skip page, continue to next |
| Complete source failure | Mark job as failed, preserve existing data |
| Image download failure | Use placeholder, log warning |
| Duplicate detection uncertain | Flag for admin review, don't auto-merge |

### J.4 Data Preservation Rules

1. **Failed scrape never deletes data**: If a scrape fails, all existing source_products records remain untouched
2. **Staleness flagging**: Products not verified in >48 hours show "Price may be outdated" indicator
3. **Graceful degradation**: Partial scrape results are saved; only failed products are skipped
4. **Availability caution**: A product is only marked unavailable if the source explicitly reports it as out of stock AND it was previously in stock (to avoid false negatives from scrape errors)

---

## K. Standard Scraping Adapter Interface

### K.1 TypeScript Interface

```typescript
/**
 * Standard interface that all scraping adapters must implement.
 * Each adapter handles one shopping website.
 */
interface ScrapingAdapter {
  /** Unique identifier for this adapter type */
  readonly adapterType: string;
  
  /** Human-readable name */
  readonly name: string;
  
  /**
   * Initialize the adapter with source configuration.
   * Called before any scraping operations.
   */
  initialize(config: SourceConfig): Promise<void>;
  
  /**
   * Fetch and extract products from the source.
   * Must handle pagination internally.
   */
  extractProducts(options?: ExtractionOptions): AsyncGenerator<RawProduct[]>;
  
  /**
   * Normalize a raw product into the standard format.
   */
  normalizeProduct(raw: RawProduct): NormalizedProduct;
  
  /**
   * Validate a normalized product.
   * Returns validation errors if any.
   */
  validateProduct(product: NormalizedProduct): ValidationResult;
  
  /**
   * Clean up resources (close browser, connections, etc.)
   */
  destroy(): Promise<void>;
}

/** Source configuration from database */
interface SourceConfig {
  id: string;
  name: string;
  baseUrl: string;
  adapterType: string;
  rateLimitMs: number;
  config: Record<string, any>;
}

/** Options for product extraction */
interface ExtractionOptions {
  /** Maximum pages to process (for testing/limiting) */
  maxPages?: number;
  /** Start from specific page */
  startPage?: number;
  /** Only extract specific categories */
  categories?: string[];
  /** Abort signal for cancellation */
  signal?: AbortSignal;
}

/** Raw product as extracted from source (unnormalized) */
interface RawProduct {
  /** Source-specific product identifier */
  sourceProductId: string;
  /** Raw data as extracted (adapter-specific structure) */
  rawData: Record<string, any>;
  /** Page URL where product was found */
  sourceUrl: string;
}

/** Normalized product in standard format */
interface NormalizedProduct {
  sourceProductId: string;
  name: string;
  nameAr?: string;
  brand?: string;
  category?: string;
  description?: string;
  descriptionAr?: string;
  imageUrl?: string;
  variants: NormalizedVariant[];
  price: PriceInfo;
  availability: AvailabilityStatus;
  productUrl: string;
  extractedAt: Date;
}

interface NormalizedVariant {
  name: string;
  sizeWeight?: string;
  colorFlavor?: string;
  barcode?: string;
  sku?: string;
  attributes?: Record<string, string>;
}

interface PriceInfo {
  current: number;        // NUMERIC(10,3)
  original?: number;      // Before discount
  currency: 'BHD';
  discountPercentage?: number;
}

type AvailabilityStatus = 'in_stock' | 'out_of_stock' | 'limited' | 'unknown';

interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}
```

### K.2 Adapter Registration

```typescript
/**
 * Adapter registry - maps adapter types to implementations
 */
class AdapterRegistry {
  private adapters: Map<string, new () => ScrapingAdapter> = new Map();
  
  register(type: string, adapterClass: new () => ScrapingAdapter): void {
    this.adapters.set(type, adapterClass);
  }
  
  create(type: string): ScrapingAdapter {
    const AdapterClass = this.adapters.get(type);
    if (!AdapterClass) {
      throw new Error(`Unknown adapter type: ${type}`);
    }
    return new AdapterClass();
  }
  
  getAvailableTypes(): string[] {
    return Array.from(this.adapters.keys());
  }
}

// Registration (done at startup)
const registry = new AdapterRegistry();
// registry.register('store-a', StoreAAdapter);
// registry.register('store-b', StoreBAdapter);
// Adapters will be registered when website URLs are provided
```

### K.3 Base Adapter (Abstract)

```typescript
/**
 * Base adapter with common functionality.
 * Specific adapters extend this class.
 */
abstract class BaseAdapter implements ScrapingAdapter {
  abstract readonly adapterType: string;
  abstract readonly name: string;
  
  protected config!: SourceConfig;
  protected httpClient: HttpClient;
  protected logger: ScraperLogger;
  
  async initialize(config: SourceConfig): Promise<void> {
    this.config = config;
    this.httpClient = new HttpClient({
      baseUrl: config.baseUrl,
      rateLimitMs: config.rateLimitMs,
      retries: 3,
      retryDelay: 1000,
    });
    this.logger = new ScraperLogger(config.name);
  }
  
  abstract extractProducts(options?: ExtractionOptions): AsyncGenerator<RawProduct[]>;
  abstract normalizeProduct(raw: RawProduct): NormalizedProduct;
  
  validateProduct(product: NormalizedProduct): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    
    if (!product.name) errors.push('Product name is required');
    if (!product.sourceProductId) errors.push('Source product ID is required');
    if (product.price.current <= 0) errors.push('Price must be positive');
    if (product.price.current > 9999) warnings.push('Unusually high price');
    if (!product.productUrl) errors.push('Product URL is required');
    if (!product.imageUrl) warnings.push('No product image available');
    
    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }
  
  async destroy(): Promise<void> {
    await this.httpClient.close();
  }
}
```

---

## L. API Endpoint and Data-Flow Plan

### L.1 Data Access Pattern

Since we're using Supabase directly from the frontend (with RLS), most data access goes through the Supabase client rather than custom API endpoints. However, we define data access patterns clearly:

### L.2 Data Access Modules

```
src/lib/supabase/
├── client.ts              → Supabase browser client
├── server.ts              → Supabase server client (for API routes)
├── queries/
│   ├── products.ts        → Product catalogue queries
│   ├── shopping-lists.ts  → Shopping list CRUD
│   ├── shopping-items.ts  → Shopping list item operations
│   ├── users.ts           → User/profile queries
│   ├── notifications.ts   → Notification queries
│   └── admin.ts           → Admin-only queries
├── mutations/
│   ├── products.ts        → Product mutations (admin)
│   ├── shopping-lists.ts  → List mutations
│   ├── shopping-items.ts  → Item mutations (purchase, etc.)
│   └── sharing.ts         → Share/assign operations
└── subscriptions/
    ├── shopping-lists.ts  → Real-time list updates
    ├── shopping-items.ts  → Real-time item updates
    └── notifications.ts   → Real-time notifications
```

### L.3 Key Data Flows

#### Product Search Flow
```
User Input → SearchBar (debounced 300ms)
  → products.query.searchProducts({ query, filters, sort, page })
    → Supabase: SELECT with full-text search + filters + pagination
      → Return paginated results with store listings
        → ProductGrid renders ProductCards
```

#### Add to Shopping List Flow
```
User clicks "Add to List" on ProductCard
  → shopping-lists.mutation.addItem({
      listId, productId, variantId, quantity, unit,
      preferredSourceId, maxPrice, notes
    })
    → INSERT shopping_list_items
    → INSERT item_price_snapshots (capture current price)
    → UPDATE shopping_lists.estimated_total
    → Return updated item
      → UI updates optimistically
```

#### Shopper Purchase Flow
```
Shopper taps "Purchased" on ShopperProductCard
  → PurchaseDialog opens → Enter actual price/qty
  → shopping-items.mutation.markPurchased({
      itemId, actualPrice, actualQuantity, notes, replacement
    })
    → UPDATE shopping_list_items SET status='purchased', ...
    → INSERT item_activity_logs
    → UPDATE shopping_lists.actual_total
    → Supabase Realtime broadcasts change
      → Planner sees update immediately
```

#### Sharing Flow
```
Planner clicks "Share" → ShareDialog opens
  → users.query.searchUsers({ query }) → Show matching users
  → sharing.mutation.assignShopper({ listId, userId })
    → INSERT shopping_list_members (role='shopper', status='pending')
    → INSERT notifications (type='list_assigned')
    → Supabase Realtime notifies User 2
      → User 2 sees notification
      → User 2 accepts → UPDATE status='accepted'
      → Both users see real-time updates
```

### L.4 Query Patterns

#### Product Search (Full-text + Filters)
```sql
SELECT p.*, 
  json_agg(sp.*) as store_listings,
  pc.name as category_name
FROM products p
LEFT JOIN source_products sp ON sp.product_id = p.id AND sp.is_available = true
LEFT JOIN product_categories pc ON pc.id = p.category_id
WHERE to_tsvector('english', p.name || ' ' || coalesce(p.brand, '')) 
  @@ plainto_tsquery('english', $searchQuery)
  AND ($categoryFilter IS NULL OR p.category_id = $categoryFilter)
  AND ($brandFilter IS NULL OR p.brand = $brandFilter)
  AND ($minPrice IS NULL OR sp.current_price >= $minPrice)
  AND ($maxPrice IS NULL OR sp.current_price <= $maxPrice)
  AND ($storeFilter IS NULL OR sp.source_id = $storeFilter)
GROUP BY p.id, pc.name
ORDER BY MIN(sp.current_price) ASC  -- or other sort
LIMIT $pageSize OFFSET $offset;
```

#### Shopping List with Items
```sql
SELECT sl.*, 
  json_build_object('display_name', pr.display_name, 'avatar_url', pr.avatar_url) as owner,
  (SELECT json_agg(json_build_object(
    'id', sli.id, 'product_id', sli.product_id, 'custom_name', sli.custom_name,
    'quantity', sli.quantity, 'unit', sli.unit, 'status', sli.status,
    'actual_price', sli.actual_price, 'estimated_price', ips.estimated_price,
    'current_price', ips.current_price, 'product_name', p.name,
    'product_image', p.base_image_url, 'brand', p.brand
  )) FROM shopping_list_items sli
   LEFT JOIN item_price_snapshots ips ON ips.item_id = sli.id
   LEFT JOIN products p ON p.id = sli.product_id
   WHERE sli.list_id = sl.id
   ORDER BY sli.category_sort, sli.sort_order
  ) as items
FROM shopping_lists sl
JOIN profiles pr ON pr.id = sl.owner_id
WHERE sl.id = $listId
  AND (sl.owner_id = auth.uid() OR sl.id IN (
    SELECT list_id FROM shopping_list_members 
    WHERE user_id = auth.uid() AND status = 'accepted'
  ));
```

---

## M. Real-Time Synchronization Strategy

### M.1 Supabase Realtime Configuration

```typescript
// Channels we subscribe to:

// 1. Shopping List Updates (for assigned members)
supabase.channel(`list:${listId}`)
  .on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'shopping_lists',
    filter: `id=eq.${listId}`
  }, handleListUpdate)
  .subscribe();

// 2. Shopping List Items (for real-time purchase updates)
supabase.channel(`items:${listId}`)
  .on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'shopping_list_items',
    filter: `list_id=eq.${listId}`
  }, handleItemUpdate)
  .subscribe();

// 3. User Notifications
supabase.channel(`notifications:${userId}`)
  .on('postgres_changes', {
    event: 'INSERT',
    schema: 'public',
    table: 'notifications',
    filter: `user_id=eq.${userId}`
  }, handleNewNotification)
  .subscribe();
```

### M.2 Real-Time Update Flow

```
Shopper marks item purchased
  → UPDATE shopping_list_items (Supabase)
    → RLS verifies permission
    → Row updated in PostgreSQL
      → Supabase Realtime broadcasts to all subscribers
        → Planner's browser receives 'UPDATE' event
          → React state updated
            → UI reflects new status immediately
```

### M.3 Conflict Resolution

For real-time updates, we use a **last-write-wins with activity log** strategy:

1. Each update includes `updated_at` timestamp
2. Activity log records every change with user_id and timestamp
3. If two users modify the same item simultaneously:
   - Both updates are applied (different fields typically)
   - If same field, last write wins
   - Activity log shows full history for audit
4. Critical fields (status, actual_price) use optimistic locking:
   - Client sends expected `updated_at`
   - Server rejects if record has been modified since

### M.4 Presence (Optional Enhancement)

```typescript
// Show who's currently viewing a shopping list
supabase.channel(`presence:${listId}`, { config: { presence: { key: userId } } })
  .on('presence', { event: 'sync' }, handlePresenceSync)
  .on('presence', { event: 'join' }, handleUserJoin)
  .on('presence', { event: 'leave' }, handleUserLeave)
  .subscribe();
```

---

## N. PWA and Offline Synchronization Strategy

### N.1 PWA Configuration

```json
// public/manifest.json
{
  "name": "Smart Shopping Bahrain",
  "short_name": "SmartShop BH",
  "description": "Smart shopping with live product catalogue",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#16a34a",
  "orientation": "portrait-primary",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "categories": ["shopping", "food"],
  "lang": "en",
  "dir": "ltr"
}
```

### N.2 Service Worker Strategy

```
┌──────────────────────────────────────────────────────────┐
│                   SERVICE WORKER                           │
├──────────────────────────────────────────────────────────┤
│                                                            │
│  CACHE STRATEGIES:                                         │
│                                                            │
│  App Shell (HTML, JS, CSS)                                │
│  → Strategy: Stale-while-revalidate                       │
│  → Cache: app-shell-v1                                    │
│                                                            │
│  Product Images                                            │
│  → Strategy: Cache-first (with expiry)                    │
│  → Cache: product-images                                  │
│  → Max entries: 500, Max age: 7 days                     │
│                                                            │
│  Shopping Lists (active)                                   │
│  → Strategy: Network-first, fallback to cache             │
│  → Cache: shopping-lists                                  │
│  → Updated on every successful fetch                      │
│                                                            │
│  Product Data (viewed)                                     │
│  → Strategy: Network-first, fallback to cache             │
│  → Cache: product-data                                    │
│  → Max age: 24 hours                                      │
│                                                            │
│  API Responses                                             │
│  → Strategy: Network-only (never cache API)               │
│                                                            │
└──────────────────────────────────────────────────────────┘
```

### N.3 Offline Shopping List Access

```typescript
// When online: Fetch and cache shopping list
async function syncShoppingList(listId: string) {
  const list = await supabase.from('shopping_lists').select(`
    *, items:shopping_list_items(*, product:products(*), snapshot:item_price_snapshots(*))
  `).eq('id', listId).single();
  
  // Store in IndexedDB for offline access
  await localDB.shoppingLists.put({
    id: listId,
    data: list,
    lastSyncedAt: new Date(),
    version: Date.now(),
  });
}

// When offline: Load from IndexedDB
async function getOfflineShoppingList(listId: string) {
  return await localDB.shoppingLists.get(listId);
}
```

### N.4 Offline Changes Queue

```typescript
interface PendingOperation {
  id: string;           // UUID for deduplication
  type: 'item_update' | 'item_add' | 'item_remove';
  payload: any;
  timestamp: number;    // Client timestamp
  listId: string;
  itemId?: string;
  retryCount: number;
}

// When offline, queue changes
async function queueOfflineChange(operation: PendingOperation) {
  await localDB.pendingOperations.add({
    ...operation,
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    retryCount: 0,
  });
  
  // Update local state immediately (optimistic)
  await applyLocalChange(operation);
}

// When back online, sync pending changes
async function syncPendingChanges() {
  const pending = await localDB.pendingOperations.toArray();
  
  for (const op of pending.sort((a, b) => a.timestamp - b.timestamp)) {
    try {
      await executeServerOperation(op);
      await localDB.pendingOperations.delete(op.id);
    } catch (error) {
      if (error.conflict) {
        // Server has newer data - resolve conflict
        await resolveConflict(op, error.serverData);
      } else {
        op.retryCount++;
        if (op.retryCount > 3) {
          // Mark as failed, notify user
          await localDB.failedOperations.add(op);
          await localDB.pendingOperations.delete(op.id);
        } else {
          await localDB.pendingOperations.put(op);
        }
      }
    }
  }
}
```

### N.5 Conflict Resolution Strategy

| Scenario | Resolution |
|----------|-----------|
| Shopper marks purchased, Planner removes item | Shopper's action wins (item was actually bought) |
| Two price updates for same item | Latest timestamp wins |
| Shopper changes quantity, Planner also changes | Planner's change wins (they set the request) |
| Offline item addition conflicts with list deletion | Item addition is discarded (list no longer exists) |

### N.6 Offline Indicators

```typescript
// Connection status hook
function useConnectionStatus() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingCount, setPendingCount] = useState(0);
  
  useEffect(() => {
    const handleOnline = () => { setIsOnline(true); syncPendingChanges(); };
    const handleOffline = () => setIsOnline(false);
    
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    
    // Monitor pending operations
    const interval = setInterval(async () => {
      const count = await localDB.pendingOperations.count();
      setPendingCount(count);
    }, 1000);
    
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, []);
  
  return { isOnline, pendingCount };
}
```

---

## O. Deployment Architecture

### O.1 Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        DEPLOYMENT TOPOLOGY                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │              VERCEL (Frontend)                           │    │
│  │                                                          │    │
│  │  Production: smart-shopping-bahrain.vercel.app           │    │
│  │  Staging:    smart-shopping-staging.vercel.app           │    │
│  │  Preview:    *.vercel.app (per PR)                       │    │
│  │                                                          │    │
│  │  • Automatic deployments from Git                        │    │
│  │  • Edge network CDN                                      │    │
│  │  • Environment variables per environment                 │    │
│  └─────────────────────────────────────────────────────────┘    │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │              SUPABASE (Backend)                          │    │
│  │                                                          │    │
│  │  Production: xxx.supabase.co                             │    │
│  │  Staging:    yyy.supabase.co                             │    │
│  │                                                          │    │
│  │  • PostgreSQL Database                                   │    │
│  │  • Authentication (Email/Password)                       │    │
│  │  • Realtime (WebSocket subscriptions)                    │    │
│  │  • Storage (Product images, avatars)                     │    │
│  │  • Edge Functions (optional server-side logic)           │    │
│  │  • Daily automated backups                               │    │
│  └─────────────────────────────────────────────────────────┘    │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │              RENDER (Scraping Workers)                   │    │
│  │                                                          │    │
│  │  Production: smart-shopping-scraper.onrender.com         │    │
│  │  Staging:    smart-shopping-scraper-staging.onrender.com │    │
│  │                                                          │    │
│  │  • Background Worker (always running)                    │    │
│  │  • Cron Jobs (scheduled scraping)                        │    │
│  │  • Health check endpoint                                 │    │
│  │  • Auto-deploy from Git                                  │    │
│  └─────────────────────────────────────────────────────────┘    │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### O.2 Environment Configuration

| Variable | Development | Staging | Production |
|----------|-------------|---------|------------|
| VITE_SUPABASE_URL | dev supabase URL | staging supabase URL | prod supabase URL |
| VITE_SUPABASE_ANON_KEY | dev anon key | staging anon key | prod anon key |
| SUPABASE_SERVICE_ROLE_KEY | dev service key | staging service key | prod service key |
| VITE_APP_ENV | development | staging | production |
| SCRAPER_API_KEY | dev key | staging key | prod key |

### O.3 CI/CD Pipeline

```
Git Push → GitHub
  │
  ├──→ Vercel (auto-deploy frontend)
  │     ├── Preview deployment (PR)
  │     ├── Staging (main branch)
  │     └── Production (release tag)
  │
  ├──→ Render (auto-deploy worker)
  │     ├── Staging (main branch)
  │     └── Production (release tag)
  │
  └──→ Supabase (manual migration)
        ├── Run migrations via CLI
        └── Verify RLS policies
```

### O.4 Backup Strategy

| Component | Backup Method | Frequency | Retention |
|-----------|--------------|-----------|-----------|
| PostgreSQL | Supabase automated | Daily | 7 days (free) / 30 days (pro) |
| Product Images | Supabase Storage | Included | Same as DB |
| Environment Variables | Manual (encrypted vault) | On change | Permanent |
| Code | GitHub | Every commit | Permanent |

### O.5 Monitoring

| Component | Monitoring |
|-----------|-----------|
| Frontend | Vercel Analytics, browser error tracking |
| Database | Supabase dashboard, query performance |
| Scraping | Custom logs, job success/failure rates |
| Uptime | Render health checks, external ping |

---

## P. Testing Strategy

### P.1 Test Pyramid

```
         ┌─────────┐
         │  E2E    │  ← 5-10 critical user flows
         │  Tests  │
        ┌┴─────────┴┐
        │ Integration│  ← API, Auth, Realtime, RLS
        │   Tests    │
       ┌┴────────────┴┐
       │  Unit Tests   │  ← Components, hooks, utilities
       │               │
       └───────────────┘
```

### P.2 Unit Tests

| Area | Tool | Coverage Target |
|------|------|----------------|
| React Components | Vitest + React Testing Library | 80% |
| Utility Functions | Vitest | 95% |
| Custom Hooks | Vitest + React Hooks Testing | 85% |
| Pricing Calculations | Vitest | 100% |
| Form Validation | Vitest | 95% |

### P.3 Integration Tests

| Area | Tool | Description |
|------|------|-------------|
| Supabase Queries | Vitest + Supabase local | Test query functions against local DB |
| Auth Flows | Vitest + Supabase local | Register, login, password reset |
| RLS Policies | SQL tests | Verify unauthorized access is blocked |
| Real-time Updates | Vitest + Supabase local | Verify subscription updates |
| Shopping List Operations | Vitest | Create, edit, share, complete |

### P.4 E2E Tests

| Scenario | Tool | Description |
|----------|------|-------------|
| Complete shopping flow | Playwright | User 1 creates list → User 2 shops → Summary |
| Unauthorized access | Playwright | Attempt to access others' lists |
| Offline shopping | Playwright | Disable network → complete list → reconnect |
| Admin operations | Playwright | Manage sources, view scraping status |
| Mobile responsive | Playwright | Test shopper mode on mobile viewport |

### P.5 RLS Permission Tests

```sql
-- Test: User cannot view another user's private list
BEGIN;
  SELECT set_config('request.jwt.claim.sub', 'user-2-uuid', true);
  SELECT count(*) = 0 FROM shopping_lists WHERE owner_id = 'user-1-uuid' AND id NOT IN (
    SELECT list_id FROM shopping_list_members WHERE user_id = 'user-2-uuid'
  );
COMMIT;

-- Test: Shopper can update item status but not add items
BEGIN;
  SELECT set_config('request.jwt.claim.sub', 'shopper-uuid', true);
  -- This should succeed:
  UPDATE shopping_list_items SET status = 'purchased' WHERE id = 'item-uuid' AND list_id = 'shared-list-uuid';
  -- This should fail:
  INSERT INTO shopping_list_items (list_id, custom_name) VALUES ('shared-list-uuid', 'test');
COMMIT;
```

### P.6 Test Environment

- **Unit/Integration**: Vitest with Supabase local (Docker)
- **E2E**: Playwright with staging Supabase project
- **CI**: GitHub Actions running all test suites
- **Coverage**: Reported per PR, minimum thresholds enforced

---

## Q. Development Phases and Acceptance Criteria

### Phase 1 – Architecture and Planning ✅ (Current Phase)

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| Architecture Blueprint | This document approved |
| Database Schema | All tables defined with RLS policies |
| Component Inventory | All components listed with props |
| API Contracts | Data access patterns documented |
| UI/UX Specifications | All screens specified |
| Technology Decisions | All major decisions justified |

### Phase 2 – Foundation and UI

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| Project initialized | React + TypeScript + Tailwind + shadcn/ui working |
| Design system | Colors, typography, spacing tokens defined |
| Layout components | Sidebar, header, mobile nav responsive |
| Supabase connected | Client configured, env variables working |
| Auth implemented | Login, register, forgot password functional |
| Routing | All routes configured with auth guards |
| PWA manifest | Manifest configured, icons created |

### Phase 3 – User Management and Shopping Lists

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| User profiles | Create, view, edit profile |
| Shopping list CRUD | Create, edit, delete, duplicate lists |
| List items | Add, remove, edit items with quantities |
| Price snapshots | Price captured at time of adding |
| Sharing | Assign shopper, accept/reject |
| Notifications | In-app notifications for assignments |
| RLS policies | All policies tested and verified |
| Activity logs | All changes logged |

### Phase 4 – Product Catalogue

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| Product database | Tables populated (seed data for development) |
| Product search | Full-text search with debounce |
| Filters | Category, brand, store, price, availability |
| Product details | Full product page with variants |
| Price comparison | Multi-store price display |
| Product images | Optimized loading with fallbacks |
| Pagination | Efficient pagination or infinite scroll |

### Phase 5 – Scraping Engine

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| Adapter architecture | Base adapter + registry working |
| First adapter | Connected to first website (URLs TBD) |
| Data pipeline | Normalize → Deduplicate → Validate → Upsert |
| Scheduling | Cron-based scraping per source |
| Error handling | Retries, logging, graceful failures |
| Admin monitoring | View jobs, logs, trigger manual scrapes |
| Price history | Historical prices recorded |

### Phase 6 – Shopper Mode

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| Mobile interface | Full-screen shopper mode |
| Product cards | Large, touch-friendly |
| Purchase flow | Mark purchased, enter price/qty |
| Substitutions | Suggest replacement products |
| Progress tracking | Real-time progress bar |
| Shopping summary | Final cost breakdown |
| Real-time sync | Planner sees updates immediately |

### Phase 7 – PWA

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| Installable | Install prompt on all platforms |
| Service worker | Caching strategies implemented |
| Offline lists | Shopping lists accessible offline |
| Offline changes | Queue and sync when reconnected |
| Conflict resolution | Safe merge strategy working |
| Indicators | Online/offline status visible |

### Phase 8 – Testing and Production

| Deliverable | Acceptance Criteria |
|-------------|-------------------|
| Unit tests | >80% coverage on critical paths |
| Integration tests | All API functions tested |
| E2E tests | Complete shopping flow automated |
| Security audit | RLS tested, unauthorized access blocked |
| Performance | Lighthouse score >90 |
| Deployment | Production environment live |
| Documentation | All docs complete |
| Backup verification | Restore test passed |

---

## R. Environment Variable Requirements

### Frontend (Vite - exposed to client)
```bash
VITE_SUPABASE_URL          # Supabase project URL
VITE_SUPABASE_ANON_KEY     # Supabase anonymous key
VITE_APP_URL               # Application URL
VITE_APP_NAME              # Application name
VITE_APP_ENV               # Environment (development/staging/production)
VITE_STORAGE_BUCKET        # Storage bucket name for images
VITE_ENABLE_OFFLINE        # Enable PWA offline features
VITE_ENABLE_REALTIME       # Enable Supabase Realtime
VITE_ENABLE_NOTIFICATIONS  # Enable notification system
VITE_TIMEZONE              # Display timezone (Asia/Bahrain)
VITE_CURRENCY              # Currency code (BHD)
VITE_CURRENCY_DECIMALS     # Decimal places (3)
```

### Server-side Only (NEVER exposed to client)
```bash
SUPABASE_SERVICE_ROLE_KEY  # Supabase service role key (scraper only)
SCRAPER_API_KEY            # API key for scraper communication
```

### Scraper Worker (Render)
```bash
SUPABASE_URL               # Supabase project URL
SUPABASE_SERVICE_ROLE_KEY  # Service role for writing data
SCRAPER_PORT               # Worker port (default 3001)
SCRAPER_CONCURRENCY        # Max concurrent adapters (default 3)
SCRAPER_LOG_LEVEL          # Logging level (info/warn/error/debug)
```

---

## S. Risks, Assumptions and Technical Decisions

### S.1 Risks

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Website structure changes break scraper | High | Modular adapters, admin notification on failure, manual override |
| Websites block scraping | High | Respect robots.txt, use reasonable rate limits, prefer APIs if available |
| Supabase free tier limits | Medium | Monitor usage, plan for upgrade, optimize queries |
| Poor mobile connectivity during shopping | Medium | Offline-first design, IndexedDB caching, sync queue |
| Product matching errors (wrong deduplication) | Medium | Admin review queue for uncertain matches, never auto-merge |
| Real-time connection drops | Low | Auto-reconnect, fallback to polling, show sync status |
| Data privacy concerns | Low | All data encrypted at rest, RLS enforced, no public access |

### S.2 Assumptions

1. **Website URLs**: Actual Bahrain shopping website URLs will be provided before Phase 5
2. **User count**: V1 targets 2 registered users; architecture supports scaling to hundreds
3. **Product volume**: Initial catalogue may have 1,000–10,000 products across sources
4. **Scraping legality**: Websites permit scraping for price comparison (to be verified)
5. **Image hosting**: Product images will be downloaded and stored in Supabase Storage (not hotlinked)
6. **Currency**: Only BHD is supported; no multi-currency in V1
7. **Language**: English only in V1; Arabic RTL support planned for V2
8. **Authentication**: Email/password only in V1; social login planned for V2
9. **Mobile OS**: PWA approach works on both iOS and Android without native code
10. **Browser support**: Modern evergreen browsers (Chrome, Firefox, Safari, Edge)

### S.3 Key Technical Decisions

| # | Decision | Alternatives Considered | Rationale |
|---|----------|------------------------|-----------|
| 1 | React SPA (Vite) instead of Next.js | Next.js SSR/SSG | Catalogue is dynamic, real-time focused. SSR adds complexity without SEO benefit (authenticated app). Supabase handles server operations. |
| 2 | Supabase over Firebase | Firebase, custom backend | PostgreSQL is more powerful for relational data (products, prices, lists). RLS is cleaner than Firebase rules. SQL migrations are version-controllable. |
| 3 | Separate scraping worker | Edge functions, same server | Scraping is resource-intensive (browser automation). Needs independent scaling. Different deployment cadence. |
| 4 | Canonical product + store listings | Single product table with store columns | Enables N-store comparison without schema changes. Clean separation of product identity from store-specific data. |
| 5 | Price snapshots on list items | Always use current price | Users expect the price they saw when adding. Prevents confusion from silent price changes. |
| 6 | IndexedDB for offline | LocalStorage, Cache API | IndexedDB handles structured data better. Supports larger storage. Works with our sync queue pattern. |
| 7 | NUMERIC(10,3) for prices | FLOAT, INTEGER (fils) | NUMERIC avoids floating-point errors. 3 decimal places matches BHD convention. 10 digits sufficient for any product price. |
| 8 | Internal sharing only (v1) | Public links, email invitations | Simpler security model. Both users verified. No risk of link sharing abuse. Can add public links in v2. |
| 9 | Activity log for audit | Event sourcing, simple timestamps | Activity log provides full audit trail without event sourcing complexity. Supports "who changed what and when." |
| 10 | shadcn/ui over component library | Material UI, Ant Design | shadcn/ui gives full control over styling. Copy-paste approach means no runtime dependency. Matches Tailwind ecosystem. |

### S.4 Open Questions (Requiring Input)

1. **Website URLs**: What are the specific Bahrain shopping websites to scrape?
2. **Scraping authorization**: Do we have permission to scrape these websites?
3. **Admin users**: Who will be the initial admin users?
4. **Product categories**: Is there a preferred initial category structure?
5. **Image storage limits**: What's the expected image volume? (affects Supabase Storage plan)
6. **Notification delivery**: Email notifications in addition to in-app? (V1 or V2?)

---

## Appendix: Design Tokens

### Colors
```css
/* Primary - Shopping Green */
--primary: #16a34a;        /* green-600 */
--primary-hover: #15803d;  /* green-700 */
--primary-light: #dcfce7;  /* green-100 */

/* Neutral */
--background: #ffffff;
--foreground: #0f172a;     /* slate-900 */
--muted: #f8fafc;          /* slate-50 */
--muted-foreground: #64748b; /* slate-500 */
--border: #e2e8f0;         /* slate-200 */

/* Status */
--success: #16a34a;        /* green-600 */
--warning: #d97706;        /* amber-600 */
--error: #dc2626;          /* red-600 */
--info: #2563eb;           /* blue-600 */

/* Shopping-specific */
--purchased: #16a34a;      /* green */
--unavailable: #dc2626;    /* red */
--substituted: #d97706;    /* amber */
--skipped: #64748b;        /* slate */
--pending: #94a3b8;        /* slate-400 */
```

### Typography
```css
--font-sans: 'Inter', system-ui, -apple-system, sans-serif;
--font-size-xs: 0.75rem;    /* 12px */
--font-size-sm: 0.875rem;   /* 14px */
--font-size-base: 1rem;     /* 16px */
--font-size-lg: 1.125rem;   /* 18px */
--font-size-xl: 1.25rem;    /* 20px */
--font-size-2xl: 1.5rem;    /* 24px */
--font-size-3xl: 1.875rem;  /* 30px */
```

### Spacing
```css
--space-1: 0.25rem;   /* 4px */
--space-2: 0.5rem;    /* 8px */
--space-3: 0.75rem;   /* 12px */
--space-4: 1rem;      /* 16px */
--space-6: 1.5rem;    /* 24px */
--space-8: 2rem;      /* 32px */
--space-12: 3rem;     /* 48px */
--space-16: 4rem;     /* 64px */
```

### Border Radius
```css
--radius-sm: 0.25rem;   /* 4px */
--radius-md: 0.375rem;  /* 6px */
--radius-lg: 0.5rem;    /* 8px */
--radius-xl: 0.75rem;   /* 12px */
--radius-full: 9999px;
```

### Shadows
```css
--shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
--shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);
--shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
```

---

*End of Architecture Blueprint*  
*Awaiting approval to proceed with Phase 1 implementation.*
