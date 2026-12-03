// ===========================================
// Real browser extraction, bounded and guarded
// ===========================================
//
// Replaces the simulated adapter. Nothing here invents a product: a page that
// yields no usable rows yields none, and the caller keeps the last known-good
// data and marks the record stale.
//
// Scraped content is DATA. Selectors come from the source's configuration, and
// everything read out of the page is a string that is parsed in Node. The page
// is never asked to evaluate anything the site supplied, and no value from the
// page becomes code.
//
// Every request the page makes is checked, not just the page URL. A storefront
// controls its own subresources, so an image or script URL is as
// attacker-influenced as a redirect.
//
// One honest limitation: inside Chromium the socket cannot be pinned to an
// address the guard approved, the way worker/src/guarded-fetch.ts does, because
// the browser resolves names itself. The checks here are the URL's shape and
// the addresses it resolves to, which leaves a narrow DNS rebinding window on
// the browser path only. Closing it needs network-level egress restrictions in
// the deployment, which is why the release checklist asks for them.

import type { BrowserContext, Page, Route } from 'playwright';
import { parseBhd, type MoneyFailureReason } from '../../src/lib/money.ts';
import {
  canonicalProductUrl,
  sourceProductKey,
  type ProductProvenance,
} from '../../src/lib/scraper/identity.ts';
import { checkScrapeTarget, type GuardOptions, type TargetCheck } from '../../src/lib/scraper/net-guard.ts';
import { resolveAllAddresses } from './dns.ts';

// ===========================================
// Configuration, supplied per source
// ===========================================

export interface FieldSpec {
  /** CSS selector relative to the product container. Omit to read the container. */
  selector?: string;
  /** Attribute to read. Omit to read the trimmed text. */
  attr?: string;
}

export interface SourceExtractionConfig {
  /** Absolute listing URLs to start from. */
  listingUrls: string[];
  /** Selector for one product container. */
  productSelector: string;
  fields: {
    name: FieldSpec;
    price: FieldSpec;
    link: FieldSpec;
    image?: FieldSpec;
    nameAr?: FieldSpec;
    unit?: FieldSpec;
    packSize?: FieldSpec;
    availability?: FieldSpec;
    sourceProductId?: FieldSpec;
  };
  /** Selector for a next-page link, followed up to the page bound. */
  nextPageSelector?: string;
  /** Waited for before reading, for pages that render late. */
  waitForSelector?: string;
  /** Store or branch the prices apply to. */
  store: string;
  /** Region code, e.g. 'BH'. */
  region: string;
  /** Unit used when a product does not state one. */
  defaultUnit: string;
}

export interface ExtractionBounds {
  maxPages: number;
  maxProducts: number;
  /** Per-navigation timeout. */
  pageTimeoutMs: number;
  /** Whole-job deadline across all pages. */
  totalTimeoutMs: number;
  /** Pause between navigations, to stay polite to the source. */
  rateLimitMs: number;
}

export const DEFAULT_BOUNDS: ExtractionBounds = {
  maxPages: 5,
  maxProducts: 500,
  pageTimeoutMs: 20_000,
  totalTimeoutMs: 120_000,
  rateLimitMs: 2000,
};

export interface ExtractionContext {
  sourceId: string;
  sourceName: string;
  adapterType: string;
  config: SourceExtractionConfig;
  bounds: ExtractionBounds;
  /** Replaced in tests. Production uses the real net-guard. */
  guard?: { checkTarget: (url: string) => Promise<TargetCheck> };
  guardOptions?: GuardOptions;
  /** Returns false to abort mid-run, used for cancellation. */
  shouldContinue?: () => boolean | Promise<boolean>;
}

// ===========================================
// Results
// ===========================================

export interface ExtractedProduct {
  /** Stable identity within the source. */
  key: string;
  name: string;
  nameAr: string | null;
  /** Exact integer fils. */
  priceFils: number;
  imageUrl: string | null;
  availability: 'in_stock' | 'out_of_stock' | 'unknown';
  provenance: ProductProvenance;
}

export interface RejectedRow {
  reason: 'no-name' | 'no-link' | 'bad-link' | 'bad-price' | 'duplicate' | 'page-failed';
  detail: string;
  /** The raw price text, when the price was the problem. */
  rawPrice?: string;
  /**
   * The offer's identity, when the row got far enough to have one. A price
   * failure carries it so the stored offer can be marked failed and keep its
   * last good price; a row with no usable link has no identity to carry.
   */
  sourceKey?: string;
}

export interface ExtractionReport {
  products: ExtractedProduct[];
  rejected: RejectedRow[];
  pagesVisited: number;
  /** Subresource and navigation URLs the guard refused. */
  blockedRequests: string[];
  /** True when a bound stopped the run before the source ran out of pages. */
  hitBound: boolean;
  /** Set when the run stopped early for a reason worth recording. */
  stoppedBecause?: string;
}

/** One product container's raw strings, exactly as the page had them. */
interface RawRow {
  name: string | null;
  nameAr: string | null;
  price: string | null;
  link: string | null;
  image: string | null;
  unit: string | null;
  packSize: string | null;
  availability: string | null;
  sourceProductId: string | null;
}

// Resource types never needed for extraction. Skipping them saves most of the
// bytes and most of the time, and the image URL is still read from the DOM.
const SKIPPED_RESOURCE_TYPES = new Set(['image', 'media', 'font']);

export function defaultGuard(options: GuardOptions = {}) {
  return { checkTarget: (url: string) => checkScrapeTarget(url, resolveAllAddresses, options) };
}

/**
 * Installs request filtering on a context. Every request the page makes is
 * either skipped as an unneeded resource type or checked by the guard, and
 * anything refused is aborted with the URL recorded.
 */
export async function installRequestGuard(
  context: BrowserContext,
  guard: { checkTarget: (url: string) => Promise<TargetCheck> },
  blocked: string[]
): Promise<void> {
  await context.route('**/*', async (route: Route) => {
    const request = route.request();
    const url = request.url();

    if (SKIPPED_RESOURCE_TYPES.has(request.resourceType())) {
      await route.abort('blockedbyclient');
      return;
    }

    // data: and about: carry no network traffic and cannot reach a host.
    if (url.startsWith('data:') || url.startsWith('about:') || url.startsWith('blob:')) {
      await route.continue();
      return;
    }

    try {
      const checked = await guard.checkTarget(url);
      if (!checked.ok) {
        blocked.push(url);
        await route.abort('blockedbyclient');
        return;
      }
    } catch {
      blocked.push(url);
      await route.abort('blockedbyclient');
      return;
    }

    await route.continue();
  });
}

// The worker tsconfig deliberately excludes the DOM lib, so worker code cannot
// reach for browser globals by accident. `readRows` below is the one exception:
// its callback is serialized and executed inside Chromium. These minimal
// module-scoped shapes describe just the DOM surface it touches, instead of
// admitting the whole DOM lib into the worker.
interface PageElement {
  querySelector(selector: string): PageElement | null;
  getAttribute(name: string): string | null;
  readonly textContent: string | null;
}
declare const document: { querySelectorAll(selector: string): ArrayLike<PageElement> };

/** Reads the configured fields out of every product container on the page. */
async function readRows(page: Page, config: SourceExtractionConfig): Promise<RawRow[]> {
  // The function below is serialized and run in the page. It only reads the
  // DOM and returns strings; nothing from the page is evaluated as code here.
  return page.evaluate(
    ({ productSelector, fields }) => {
      const readField = (root: PageElement, spec: { selector?: string; attr?: string } | undefined) => {
        if (!spec) return null;
        const el = spec.selector ? root.querySelector(spec.selector) : root;
        if (!el) return null;
        const value = spec.attr ? el.getAttribute(spec.attr) : el.textContent;
        if (value == null) return null;
        const trimmed = value.replace(/\s+/g, ' ').trim();
        return trimmed === '' ? null : trimmed;
      };

      return Array.from(document.querySelectorAll(productSelector)).map((root) => ({
        name: readField(root, fields.name),
        nameAr: readField(root, fields.nameAr),
        price: readField(root, fields.price),
        link: readField(root, fields.link),
        image: readField(root, fields.image),
        unit: readField(root, fields.unit),
        packSize: readField(root, fields.packSize),
        availability: readField(root, fields.availability),
        sourceProductId: readField(root, fields.sourceProductId),
      }));
    },
    { productSelector: config.productSelector, fields: config.fields }
  );
}

function mapAvailability(raw: string | null): ExtractedProduct['availability'] {
  if (!raw) return 'unknown';
  const text = raw.toLowerCase();
  if (/out of stock|unavailable|sold out|غير متوفر|نفذ/.test(text)) return 'out_of_stock';
  if (/in stock|available|متوفر/.test(text)) return 'in_stock';
  return 'unknown';
}

/** Turns one raw row into a product, or explains why it cannot be one. */
function buildProduct(
  row: RawRow,
  pageUrl: string,
  context: ExtractionContext,
  extractedAt: string
): { product: ExtractedProduct } | { rejected: RejectedRow } {
  const { config, sourceId, sourceName, adapterType } = context;

  if (!row.name) {
    return { rejected: { reason: 'no-name', detail: 'Product container had no name' } };
  }
  if (!row.link) {
    return { rejected: { reason: 'no-link', detail: `No product link for "${row.name}"` } };
  }

  // A relative href must be resolved against the page it came from.
  let absolute: string;
  try {
    absolute = new URL(row.link, pageUrl).toString();
  } catch {
    return { rejected: { reason: 'bad-link', detail: `Unusable link for "${row.name}": ${row.link}` } };
  }

  const canonical = canonicalProductUrl(absolute);
  if (!canonical.ok) {
    return { rejected: { reason: 'bad-link', detail: `Link refused for "${row.name}": ${canonical.reason}` } };
  }

  // Identity before price, so an unreadable price can still be attributed to
  // the offer it belongs to.
  const key = sourceProductKey({ sourceId, sourceProductId: row.sourceProductId, canonicalUrl: canonical.url });

  const price = parseBhd(row.price);
  if (!price.ok) {
    // Never guess. A rejected price leaves the stored price untouched.
    return {
      rejected: {
        reason: 'bad-price',
        detail: `Unreadable price for "${row.name}": ${price.reason satisfies MoneyFailureReason}`,
        rawPrice: row.price ?? '',
        sourceKey: key,
      },
    };
  }

  let imageUrl: string | null = null;
  if (row.image) {
    try {
      const resolved = new URL(row.image, pageUrl).toString();
      // An image URL is stored and later loaded by a browser, so it gets the
      // same shape check as anything else.
      const checkedImage = canonicalProductUrl(resolved);
      imageUrl = checkedImage.ok ? checkedImage.url : null;
    } catch {
      imageUrl = null;
    }
  }

  const provenance: ProductProvenance = {
    sourceId,
    sourceName,
    adapterType,
    canonicalUrl: canonical.url,
    rawPriceText: row.price ?? null,
    extractedAt,
    store: config.store,
    region: config.region,
    currency: 'BHD',
    unit: row.unit ?? config.defaultUnit,
    packSize: row.packSize ?? '',
    variantKey: new URL(canonical.url).search.replace(/^\?/, ''),
    freshness: 'fresh',
  };

  return {
    product: {
      key,
      name: row.name,
      nameAr: row.nameAr,
      priceFils: price.value.fils,
      imageUrl,
      availability: mapAvailability(row.availability),
      provenance,
    },
  };
}

/**
 * Walks a source's listing pages and returns what could be read.
 *
 * Stops at whichever bound comes first: pages, products, or the whole-job
 * deadline. A failure part-way through still returns what was gathered, so a
 * partial run is usable rather than lost.
 */
export async function extractFromSource(
  context: BrowserContext,
  extraction: ExtractionContext
): Promise<ExtractionReport> {
  const { config, bounds } = extraction;
  const guard = extraction.guard ?? defaultGuard(extraction.guardOptions);
  const blockedRequests: string[] = [];

  await installRequestGuard(context, guard, blockedRequests);

  const products: ExtractedProduct[] = [];
  const rejected: RejectedRow[] = [];
  const seenKeys = new Set<string>();
  const deadline = Date.now() + bounds.totalTimeoutMs;

  let pagesVisited = 0;
  let hitBound = false;
  let stoppedBecause: string | undefined;

  const page = await context.newPage();
  page.setDefaultTimeout(bounds.pageTimeoutMs);
  page.setDefaultNavigationTimeout(bounds.pageTimeoutMs);

  try {
    const queue: string[] = [...config.listingUrls];
    const visited = new Set<string>();

    while (queue.length > 0) {
      if (pagesVisited >= bounds.maxPages) {
        hitBound = true;
        stoppedBecause = `Reached the page bound of ${bounds.maxPages}`;
        break;
      }
      if (products.length >= bounds.maxProducts) {
        hitBound = true;
        stoppedBecause = `Reached the product bound of ${bounds.maxProducts}`;
        break;
      }
      if (Date.now() >= deadline) {
        hitBound = true;
        stoppedBecause = `Reached the time bound of ${bounds.totalTimeoutMs}ms`;
        break;
      }
      if (extraction.shouldContinue && !(await extraction.shouldContinue())) {
        stoppedBecause = 'Cancelled';
        break;
      }

      const target = queue.shift()!;
      if (visited.has(target)) continue;
      visited.add(target);

      if (pagesVisited > 0 && bounds.rateLimitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, bounds.rateLimitMs));
      }

      // A navigation the guard refuses, or one that simply fails, is a failed
      // page. It must not throw out of the run: the products already gathered
      // from earlier pages are real and have to survive.
      let response: Awaited<ReturnType<typeof page.goto>> = null;
      try {
        response = await page.goto(target, { waitUntil: 'domcontentloaded' });
      } catch (error) {
        pagesVisited += 1;
        rejected.push({
          reason: 'page-failed',
          detail: `Navigation to ${target} failed: ${(error as Error).message}`,
        });
        continue;
      }
      pagesVisited += 1;

      if (!response) {
        rejected.push({ reason: 'bad-link', detail: `No response from ${target}` });
        continue;
      }
      if (response.status() >= 400) {
        rejected.push({ reason: 'bad-link', detail: `${target} returned ${response.status()}` });
        continue;
      }

      if (config.waitForSelector) {
        // A page that never renders its products is a failed page, not a
        // reason to abandon the whole run.
        await page.waitForSelector(config.waitForSelector).catch(() => undefined);
      }

      const pageUrl = page.url();
      const extractedAt = new Date().toISOString();
      const rows = await readRows(page, config);

      for (const row of rows) {
        if (products.length >= bounds.maxProducts) {
          hitBound = true;
          stoppedBecause = `Reached the product bound of ${bounds.maxProducts}`;
          break;
        }
        const built = buildProduct(row, pageUrl, extraction, extractedAt);
        if ('rejected' in built) {
          rejected.push(built.rejected);
          continue;
        }
        if (seenKeys.has(built.product.key)) {
          rejected.push({ reason: 'duplicate', detail: `Already seen ${built.product.key}` });
          continue;
        }
        seenKeys.add(built.product.key);
        products.push(built.product);
      }

      if (config.nextPageSelector && pagesVisited < bounds.maxPages) {
        const href = await page
          .locator(config.nextPageSelector)
          .first()
          .getAttribute('href')
          .catch(() => null);
        if (href) {
          try {
            const next = new URL(href, pageUrl).toString();
            if (!visited.has(next)) queue.push(next);
          } catch {
            // A broken next link ends pagination rather than the run.
          }
        }
      }
    }
  } finally {
    await page.close().catch(() => undefined);
  }

  return { products, rejected, pagesVisited, blockedRequests, hitBound, stoppedBecause };
}
