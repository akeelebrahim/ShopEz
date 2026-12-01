# Scraping Engine - Implementation Guide

## Overview

The scraping engine uses a **hybrid approach**:
- **Playwright** (Free): For most websites with JavaScript rendering
- **Firecrawl** (500 free credits/month): For complex sites like Talabat

## Architecture

```
src/lib/scraper/
├── types.ts                    ← Type definitions
├── base-adapter.ts             ← Abstract base class
├── registry.ts                 ← Adapter registry
├── pipeline.ts                 ← Full scraping pipeline
└── adapters/
    ├── playwright-adapter.ts   ← Free, handles JS sites
    └── firecrawl-adapter.ts    ← For complex sites
```

## How It Works

### 1. Pipeline Flow

```
Source Config → Create Adapter → Initialize
    ↓
Extract Raw Products (with pagination)
    ↓
Normalize (clean names, prices, etc.)
    ↓
Validate (check required fields)
    ↓
Deduplicate (remove duplicates)
    ↓
Upsert to Database
    ↓
Record Results
```

### 2. Adapter Types

#### Playwright Adapter (Free)
- **Best for**: Most e-commerce websites
- **Handles**: JavaScript rendering, dynamic content
- **Cost**: Free (runs on your server)
- **Speed**: Slower but reliable

#### Firecrawl Adapter (500 free credits/month)
- **Best for**: Complex sites (Talabat, heavily protected sites)
- **Handles**: Anti-bot, CAPTCHAs, complex JS
- **Cost**: Free tier (500 credits/month)
- **Speed**: Fast and reliable

## Usage

### Test Scrapers (Development)

1. Go to **Admin Panel** → **Test Scrapers**
2. Click **Test** on any source
3. View extracted products in real-time

### Add New Source

```typescript
const source: SourceConfig = {
  id: 'my-store',
  name: 'My Store',
  baseUrl: 'https://mystore.bh/products',
  adapterType: 'playwright', // or 'firecrawl'
  isEnabled: true,
  scrapeFrequencyHours: 24,
  rateLimitMs: 2000,
  status: 'idle',
  config: {
    // Optional: Custom CSS selectors
    selectors: {
      productCard: '.my-product-card',
      productName: '.my-product-name',
      price: '.my-price',
    },
    // Optional: Pagination pattern
    paginationPattern: 'query', // or 'path'
  },
};
```

### Firecrawl Setup

1. Sign up at [firecrawl.dev](https://firecrawl.dev)
2. Get your free API key (500 credits/month)
3. Add to `.env`:
   ```bash
   FIRECRAWL_API_KEY=fc-your-key-here
   ```
4. Or add directly in source config:
   ```typescript
   config: {
     apiKey: 'fc-your-key-here',
   }
   ```

## Production Deployment (Render Worker)

In production, the scraping engine runs on Render:

```typescript
// workers/scraper/index.ts
import { runScrapingJob } from './pipeline';

// Cron job: Run every 24 hours
async function scheduledScrape() {
  const sources = await getEnabledSources();
  
  for (const source of sources) {
    const result = await runScrapingJob(source);
    await saveJobResult(source.id, result);
  }
}
```

## Custom Selectors

For each website, you can define custom CSS selectors:

```typescript
config: {
  selectors: {
    productCard: '[data-testid="product-card"]',
    productName: 'h3.product-title',
    brand: '.brand-name',
    price: '.current-price',
    originalPrice: '.was-price',
    image: 'img.product-image',
    productLink: 'a.product-link',
    availability: '.stock-status',
  },
}
```

## Rate Limiting

- **Default**: 2000ms between requests
- **Configurable per source**: `rateLimitMs`
- **Respects website limits**: Prevents blocking

## Error Handling

| Error | Action |
|-------|--------|
| Network timeout | Retry 3x with backoff |
| HTTP 429 | Wait and retry |
| HTTP 403/401 | Mark source as error |
| Parse error (single product) | Skip product, continue |
| Parse error (entire page) | Skip page, continue |
| Complete failure | Mark job failed, preserve data |

## Data Validation

Every product is validated:
- ✅ Name required
- ✅ Price must be positive
- ✅ URL required
- ⚠️ Warnings for missing: image, brand, category

## Deduplication

Products are deduplicated by:
- Name + Brand + Price (case-insensitive)
- Source Product ID (per source)

## Price Cleaning

Handles various formats:
- `BHD 1.850` → `1.850`
- `1,850` → `1.850`
- `1.850 KD` → `1.850`
- `د.ب 1.850` → `1.850`

## Testing

### Browser (Development)
- Uses simulated data
- Tests architecture and UI
- No real scraping

### Render Worker (Production)
- Real Playwright/Firecrawl
- Real websites
- Real database updates

## Monitoring

View scraping results:
- **Admin Panel** → **Scraper Test Console**
- See: products found, added, updated, errors
- Expand results to view extracted products

## Next Steps

1. **Add real website URLs** to test with actual sites
2. **Deploy to Render** for production scraping
3. **Set up cron jobs** for scheduled scraping
4. **Connect to Supabase** for real database updates
5. **Add more adapters** for specific websites

## Cost Estimation

### Playwright (Free)
- Unlimited scraping
- Requires server resources
- Best for most sites

### Firecrawl (500 free credits/month)
- 500 pages/month free
- ~$20/month for 3,000 pages
- Best for complex sites

**Recommended**: Use Playwright for 80% of sites, Firecrawl for 20% complex sites.

## Support

For issues or questions:
1. Check scraper test console for errors
2. Review logs in browser console
3. Verify website is accessible
4. Check robots.txt for scraping permissions
