# Scraping Architecture – Smart Shopping Bahrain

## Overview

The scraping system is an independent Node.js service deployed on Render. It uses a modular adapter architecture where each shopping website has its own adapter implementation.

---

## Architecture

```
workers/scraper/
├── src/
│   ├── index.ts              → Entry point, starts worker
│   ├── config.ts             → Environment configuration
│   ├── adapters/
│   │   ├── base.ts           → Abstract base adapter
│   │   ├── registry.ts       → Adapter registration/lookup
│   │   └── [store-name]/     → One folder per store
│   │       ├── index.ts      → Adapter implementation
│   │       ├── types.ts      → Store-specific types
│   │       └── selectors.ts  → CSS selectors / extraction rules
│   ├── core/
│   │   ├── pipeline.ts       → Data processing pipeline
│   │   ├── deduplication.ts  → Product matching engine
│   │   ├── normalization.ts  → Data normalization
│   │   ├── validation.ts     → Data validation
│   │   └── http-client.ts    → Rate-limited HTTP client
│   ├── jobs/
│   │   ├── scheduler.ts      → Job scheduling
│   │   ├── executor.ts       → Job execution
│   │   └── reporter.ts       → Result reporting
│   ├── db/
│   │   ├── supabase.ts       → Supabase client (service role)
│   │   ├── products.ts       → Product CRUD operations
│   │   └── jobs.ts           → Job record operations
│   └── utils/
│       ├── logger.ts         → Structured logging
│       ├── retry.ts          → Retry logic
│       └── images.ts         → Image download/upload
├── tests/
│   ├── adapters/             → Adapter unit tests
│   ├── core/                 → Core logic tests
│   └── integration/          → Integration tests
├── package.json
├── tsconfig.json
└── README.md
```

---

## Adapter Interface

Every adapter must implement the `ScrapingAdapter` interface:

```typescript
interface ScrapingAdapter {
  readonly adapterType: string;
  readonly name: string;
  
  initialize(config: SourceConfig): Promise<void>;
  extractProducts(options?: ExtractionOptions): AsyncGenerator<RawProduct[]>;
  normalizeProduct(raw: RawProduct): NormalizedProduct;
  validateProduct(product: NormalizedProduct): ValidationResult;
  destroy(): Promise<void>;
}
```

### Adding a New Source

1. Create folder: `src/adapters/[store-name]/`
2. Implement adapter class extending `BaseAdapter`
3. Define CSS selectors or API endpoints for the store
4. Register in `src/adapters/registry.ts`
5. Add source configuration in admin panel
6. Test with `npm run scrape:test -- --source=[store-name]`

---

## Data Pipeline

```
Raw HTML/API Response
  → extractProducts()    [Parse pages, handle pagination]
  → normalizeProduct()   [Map to standard format]
  → validateProduct()    [Check required fields, reasonable prices]
  → deduplicate()        [Match existing products by barcode/name]
  → upsert()             [Insert new / Update existing in database]
  → recordPriceHistory() [Save price if changed]
  → report()             [Log results, update job status]
```

---

## Rate Limiting

Each adapter respects source-specific rate limits:
- Configured per source in `product_sources.rate_limit_ms`
- Default: 2000ms between requests
- HTTP 429 responses trigger exponential backoff
- Concurrent scraping limited to `SCRAPER_CONCURRENCY` (default: 3)

---

## Error Handling

| Error Type | Action |
|-----------|--------|
| Network timeout | Retry 3x with backoff |
| HTTP 429 | Wait + retry per rate limit |
| HTTP 403/401 | Mark source as error, alert admin |
| HTTP 500 | Retry 2x, then mark error |
| Parse error (single product) | Log warning, skip product |
| Parse error (entire page) | Log error, skip page |
| Complete failure | Mark job failed, preserve existing data |

---

## Important Rules

1. **Never delete data on failure**: Failed scrapes don't remove existing products
2. **Staleness tracking**: Products not verified in >48h show "may be outdated"
3. **No authentication bypass**: Never bypass CAPTCHAs, logins, or paywalls
4. **Respect robots.txt**: Check before scraping any new source
5. **Legal compliance**: Only scrape where permitted
6. **No invented data**: Never create product information that wasn't extracted

---

## Status: Awaiting Website URLs

The adapter framework is designed and ready. Actual store adapters will be implemented once the Bahrain shopping website URLs are provided.
