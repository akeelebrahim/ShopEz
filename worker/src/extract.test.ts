import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, BrowserContext } from 'playwright';
import { launchBrowser, newIsolatedContext } from './browser.ts';
import {
  DEFAULT_BOUNDS,
  extractFromSource,
  type ExtractionContext,
  type SourceExtractionConfig,
} from './extract.ts';
import type { TargetCheck } from '../../src/lib/scraper/net-guard.ts';
import { validateProvenance } from '../../src/lib/scraper/identity.ts';

// A fixture storefront. Nothing here touches a real shop: the point is to
// prove extraction works end to end against a page we control, before the
// owner's real target is configured.
let server: Server;
let port: number;
let base: string;
/** Subresource URLs the fixture page asks for, to prove interception. */
const requestedPaths: string[] = [];

/** Allows only the fixture server, since the real guard refuses loopback. */
function fixtureGuard(allowPort: number) {
  return {
    checkTarget: async (raw: string): Promise<TargetCheck> => {
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        return { ok: false, reason: 'unparseable', detail: raw };
      }
      if (url.protocol !== 'http:') return { ok: false, reason: 'unsupported-scheme', detail: url.protocol };
      if (url.hostname !== 'localhost') return { ok: false, reason: 'blocked-hostname', detail: url.hostname };
      if (url.port !== String(allowPort)) return { ok: false, reason: 'port-not-allowed', detail: url.port };
      return { ok: true, url, addresses: ['127.0.0.1'] };
    },
  };
}

function productCard(args: {
  name: string;
  nameAr?: string;
  price: string;
  href: string;
  image?: string;
  unit?: string;
  pack?: string;
  stock?: string;
  sku?: string;
}): string {
  return `
    <li class="product" ${args.sku ? `data-sku="${args.sku}"` : ''}>
      <a class="link" href="${args.href}"><h3 class="name">${args.name}</h3></a>
      ${args.nameAr ? `<span class="name-ar">${args.nameAr}</span>` : ''}
      <span class="price">${args.price}</span>
      ${args.unit ? `<span class="unit">${args.unit}</span>` : ''}
      ${args.pack ? `<span class="pack">${args.pack}</span>` : ''}
      ${args.stock ? `<span class="stock">${args.stock}</span>` : ''}
      ${args.image ? `<img class="img" src="${args.image}" alt="">` : ''}
    </li>`;
}

function listingPage(items: string, next?: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
    <!-- A subresource pointing at the cloud metadata endpoint. A real
         storefront controls its own subresources, so this is the shape of
         the attack the request guard exists for. -->
    <script src="http://169.254.169.254/latest/meta-data/"></script>
    <link rel="stylesheet" href="/styles.css">
    </head><body>
    <ul id="grid">${items}</ul>
    ${next ? `<a class="next" href="${next}">Next</a>` : ''}
    <script>
      // Products added after load, so a naive fetch would miss them. This is
      // why a real browser is used rather than reading the raw HTML.
      const late = document.createElement('li');
      late.className = 'product';
      late.innerHTML = '<a class="link" href="/p/late?size=1L"><h3 class="name">Late Rendered Juice</h3></a><span class="price">BHD 1.250</span>';
      document.getElementById('grid').appendChild(late);
    </script>
    </body></html>`;
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? '/';
    requestedPaths.push(path);

    if (path === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' });
      res.end('.product{display:block}');
      return;
    }

    if (path.startsWith('/page2')) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        listingPage(
          productCard({ name: 'Page Two Rice', price: 'BHD 2.400', href: '/p/rice', unit: 'kg', sku: 'SKU-RICE' })
        )
      );
      return;
    }

    if (path.startsWith('/listing')) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        listingPage(
          [
            // The exact case the old cleanPrice broke.
            productCard({
              name: 'Fresh Milk 1L',
              nameAr: 'حليب طازج',
              price: 'BHD 0.650',
              href: '/p/milk?size=1L',
              image: '/img/milk.png',
              unit: 'L',
              stock: 'In stock',
              sku: 'SKU-MILK-1L',
            }),
            // Same product page, different variant parameter. Must stay distinct.
            productCard({
              name: 'Fresh Milk 2L',
              price: 'BHD 1.150',
              href: '/p/milk?size=2L',
              unit: 'L',
              stock: 'In stock',
              sku: 'SKU-MILK-2L',
            }),
            // Arabic-Indic digits with the Arabic decimal separator.
            productCard({ name: 'Dates 500g', price: '١٢٫٣٤٥ د.ب', href: '/p/dates', pack: '500g' }),
            // Unreadable price: must be rejected, never guessed.
            productCard({ name: 'Mystery Box', price: 'Price on request', href: '/p/mystery' }),
            // A price range is two amounts, so it is not a price.
            productCard({ name: 'Bulk Flour', price: 'BHD 1.500 - 2.000', href: '/p/flour' }),
            // Another currency must never be read as BHD.
            productCard({ name: 'Imported Olive Oil', price: 'SAR 25.000', href: '/p/oil' }),
            // No link, so no identity.
            `<li class="product"><h3 class="name">Orphan Item</h3><span class="price">BHD 1.000</span></li>`,
            productCard({ name: 'Sold Out Bread', price: 'BHD 0.300', href: '/p/bread', stock: 'Out of stock' }),
          ].join('')
        ,
          '/page2'
        )
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  base = `http://localhost:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function config(overrides: Partial<SourceExtractionConfig> = {}): SourceExtractionConfig {
  return {
    listingUrls: [`${base}/listing`],
    productSelector: 'li.product',
    fields: {
      name: { selector: 'h3.name' },
      nameAr: { selector: 'span.name-ar' },
      price: { selector: 'span.price' },
      link: { selector: 'a.link', attr: 'href' },
      image: { selector: 'img.img', attr: 'src' },
      unit: { selector: 'span.unit' },
      packSize: { selector: 'span.pack' },
      availability: { selector: 'span.stock' },
      sourceProductId: { attr: 'data-sku' },
    },
    nextPageSelector: 'a.next',
    waitForSelector: 'li.product',
    store: 'Fixture Market Seef',
    region: 'BH',
    defaultUnit: 'piece',
    ...overrides,
  };
}

function extractionContext(overrides: Partial<ExtractionContext> = {}): ExtractionContext {
  return {
    sourceId: 'src-fixture',
    sourceName: 'Fixture Market',
    adapterType: 'playwright',
    config: config(),
    bounds: { ...DEFAULT_BOUNDS, rateLimitMs: 0, maxPages: 2 },
    guard: fixtureGuard(port),
    ...overrides,
  };
}

let browser: Browser;

beforeAll(async () => {
  browser = await launchBrowser();
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

async function withContext<T>(fn: (context: BrowserContext) => Promise<T>): Promise<T> {
  const context = await newIsolatedContext(browser);
  try {
    return await fn(context);
  } finally {
    await context.close();
  }
}

describe('extractFromSource: a real browser against a real page', () => {
  it('extracts products, prices in fils, and pagination', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));

    const byName = new Map(report.products.map((p) => [p.name, p]));

    // The three cases the old parser got wrong, now end to end through a
    // real browser: 0.650 is 650 fils, not 650 dinars.
    expect(byName.get('Fresh Milk 1L')?.priceFils).toBe(650);
    expect(byName.get('Fresh Milk 2L')?.priceFils).toBe(1150);
    expect(byName.get('Dates 500g')?.priceFils).toBe(12345);

    // Pagination was followed.
    expect(report.pagesVisited).toBe(2);
    expect(byName.get('Page Two Rice')?.priceFils).toBe(2400);
  }, 60_000);

  it('reads products that JavaScript added after load', async () => {
    // This is the reason for a browser rather than a plain fetch.
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    const late = report.products.find((p) => p.name === 'Late Rendered Juice');
    expect(late).toBeDefined();
    expect(late?.priceFils).toBe(1250);
  }, 60_000);

  it('keeps variants of one product apart', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    const one = report.products.find((p) => p.name === 'Fresh Milk 1L');
    const two = report.products.find((p) => p.name === 'Fresh Milk 2L');
    expect(one?.key).not.toBe(two?.key);
    expect(one?.provenance.variantKey).toBe('size=1L');
    expect(two?.provenance.variantKey).toBe('size=2L');
  }, 60_000);

  it('records complete provenance for every product', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    expect(report.products.length).toBeGreaterThan(0);
    for (const product of report.products) {
      const validation = validateProvenance(product.provenance);
      expect(validation.isValid, `${product.name}: ${validation.missing.join(',')} ${validation.errors.join(',')}`).toBe(
        true
      );
      expect(product.provenance.store).toBe('Fixture Market Seef');
      expect(product.provenance.region).toBe('BH');
      expect(product.provenance.currency).toBe('BHD');
      expect(product.provenance.sourceName).toBe('Fixture Market');
    }
  }, 60_000);

  it('keeps the raw price text for auditing', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    expect(report.products.find((p) => p.name === 'Fresh Milk 1L')?.provenance.rawPriceText).toBe('BHD 0.650');
  }, 60_000);

  it('reads unit, pack size and availability', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    const milk = report.products.find((p) => p.name === 'Fresh Milk 1L');
    const dates = report.products.find((p) => p.name === 'Dates 500g');
    const bread = report.products.find((p) => p.name === 'Sold Out Bread');
    expect(milk?.provenance.unit).toBe('L');
    expect(milk?.availability).toBe('in_stock');
    expect(dates?.provenance.packSize).toBe('500g');
    expect(dates?.provenance.unit).toBe('piece'); // the configured default
    expect(bread?.availability).toBe('out_of_stock');
  }, 60_000);

  it('resolves a relative image URL and drops nothing else', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    const milk = report.products.find((p) => p.name === 'Fresh Milk 1L');
    expect(milk?.imageUrl).toBe(`${base}/img/milk.png`);
  }, 60_000);
});

describe('extractFromSource: inventing nothing', () => {
  it('rejects every unusable row instead of guessing', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    const names = report.products.map((p) => p.name);

    // None of these may appear as a product.
    expect(names).not.toContain('Mystery Box');
    expect(names).not.toContain('Bulk Flour');
    expect(names).not.toContain('Imported Olive Oil');
    expect(names).not.toContain('Orphan Item');

    const reasons = report.rejected.map((r) => `${r.reason}:${r.detail}`);
    expect(reasons.some((r) => r.startsWith('bad-price') && r.includes('Mystery Box'))).toBe(true);
    expect(reasons.some((r) => r.includes('Bulk Flour'))).toBe(true);
    expect(reasons.some((r) => r.includes('Imported Olive Oil'))).toBe(true);
    expect(reasons.some((r) => r.startsWith('no-link') && r.includes('Orphan Item'))).toBe(true);
  }, 60_000);

  it('keeps the raw text of a rejected price so a bad parse can be traced', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    const mystery = report.rejected.find((r) => r.detail.includes('Mystery Box'));
    expect(mystery?.rawPrice).toBe('Price on request');
  }, 60_000);

  it('returns no products at all from a page that has none', async () => {
    const report = await withContext((context) =>
      extractFromSource(context, extractionContext({ config: config({ listingUrls: [`${base}/missing`] }) }))
    );
    expect(report.products).toEqual([]);
    expect(report.rejected.some((r) => r.detail.includes('404'))).toBe(true);
  }, 60_000);
});

describe('extractFromSource: subresource guarding', () => {
  it('blocks a page subresource aimed at the cloud metadata endpoint', async () => {
    // The fixture page loads a script from 169.254.169.254. A storefront
    // controls its own subresources, so this must be refused even though the
    // page itself was allowed.
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    expect(report.blockedRequests.some((u) => u.includes('169.254.169.254'))).toBe(true);
  }, 60_000);

  it('still extracts correctly while that subresource is blocked', async () => {
    const report = await withContext((context) => extractFromSource(context, extractionContext()));
    expect(report.products.length).toBeGreaterThan(4);
  }, 60_000);
});

describe('extractFromSource: bounds', () => {
  it('stops at the page bound', async () => {
    const report = await withContext((context) =>
      extractFromSource(context, extractionContext({ bounds: { ...DEFAULT_BOUNDS, rateLimitMs: 0, maxPages: 1 } }))
    );
    expect(report.pagesVisited).toBe(1);
    expect(report.products.every((p) => p.name !== 'Page Two Rice')).toBe(true);
  }, 60_000);

  it('stops at the product bound', async () => {
    const report = await withContext((context) =>
      extractFromSource(
        context,
        extractionContext({ bounds: { ...DEFAULT_BOUNDS, rateLimitMs: 0, maxPages: 2, maxProducts: 2 } })
      )
    );
    expect(report.products).toHaveLength(2);
    expect(report.hitBound).toBe(true);
    expect(report.stoppedBecause).toContain('product bound');
  }, 60_000);

  it('stops at the time bound', async () => {
    const report = await withContext((context) =>
      extractFromSource(
        context,
        extractionContext({
          bounds: { ...DEFAULT_BOUNDS, rateLimitMs: 5000, maxPages: 5, totalTimeoutMs: 1 },
        })
      )
    );
    expect(report.hitBound).toBe(true);
    expect(report.stoppedBecause).toContain('time bound');
  }, 60_000);

  it('honours a cancellation between pages', async () => {
    let calls = 0;
    const report = await withContext((context) =>
      extractFromSource(
        context,
        extractionContext({
          shouldContinue: () => {
            calls += 1;
            return calls <= 1; // allow the first page, stop before the second
          },
        })
      )
    );
    expect(report.pagesVisited).toBe(1);
    expect(report.stoppedBecause).toBe('Cancelled');
  }, 60_000);
});

describe('extractFromSource: the real guard', () => {
  it('refuses the fixture server outright, which is why these tests inject a guard', async () => {
    // With no override the real net-guard applies, loopback is refused, and
    // no products come back. This proves the production wiring.
    const report = await withContext((context) =>
      extractFromSource(context, { ...extractionContext(), guard: undefined })
    );
    expect(report.products).toEqual([]);
    expect(report.blockedRequests.some((u) => u.includes(`localhost:${port}`))).toBe(true);
  }, 60_000);
});
