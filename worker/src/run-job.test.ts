import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Browser } from 'playwright';
import { launchBrowser } from './browser.ts';
import {
  ConfigError,
  readExtractionConfig,
  runOneJob,
  toObservationRows,
  toRejectionRows,
  pageProblems,
  type ClaimedJob,
  type JobStore,
  type ObservationCounts,
  type ObservationRow,
  type RejectionRow,
  type SourceRecord,
} from './run-job.ts';
import type { ExtractionReport } from './extract.ts';
import type { TargetCheck } from '../../src/lib/scraper/net-guard.ts';

// A fixture storefront, as in extract.test.ts: a real browser against a page
// we control. What this file adds is the surrounding job lifecycle, so the
// database is a fake that records what the runner asked it to do.

let server: Server;
let port: number;
let base: string;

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

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/listing') {
      // The charset must be declared, or the browser decodes these UTF-8
      // bytes as Latin-1 and the Arabic name arrives as mojibake.
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><meta charset="utf-8"></head><body><ul>
        <li class="product"><a class="link" href="/p/milk?size=1L"><h3 class="name">Fresh Milk</h3></a>
          <span class="name-ar">حليب طازج</span><span class="price">BHD 0.650</span>
          <span class="unit">L</span><span class="stock">In Stock</span></li>
        <li class="product"><a class="link" href="/p/milk?size=2L"><h3 class="name">Fresh Milk 2L</h3></a>
          <span class="price">BHD 1.150</span><span class="unit">L</span><span class="stock">In Stock</span></li>
        <li class="product"><a class="link" href="/p/mystery"><h3 class="name">Mystery Box</h3></a>
          <span class="price">Price on request</span></li>
      </ul></body></html>`);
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

let browser: Browser;
beforeAll(async () => {
  browser = await launchBrowser();
}, 120_000);
afterAll(async () => {
  await browser?.close().catch(() => undefined);
});

function sourceConfig(overrides: Record<string, unknown> = {}) {
  return {
    listingUrls: [`${base}/listing`],
    productSelector: 'li.product',
    fields: {
      name: { selector: 'h3.name' },
      nameAr: { selector: 'span.name-ar' },
      price: { selector: 'span.price' },
      link: { selector: 'a.link', attr: 'href' },
      unit: { selector: 'span.unit' },
      availability: { selector: 'span.stock' },
    },
    store: 'Fixture Market Seef',
    region: 'BH',
    defaultUnit: 'piece',
    ...overrides,
  };
}

/** A JobStore that records every call, so the lifecycle can be asserted. */
class FakeStore implements JobStore {
  job: ClaimedJob | null;
  source: SourceRecord | null;
  cancelAfterHeartbeats = Infinity;

  heartbeats = 0;
  observations: { rows: ObservationRow[]; complete: boolean }[] = [];
  rejections: RejectionRow[][] = [];
  finished: Parameters<JobStore['finishJob']>[0] | null = null;
  logs: { level: string; message: string }[] = [];
  /** Calls in order, so "results before finish" can be asserted. */
  calls: string[] = [];
  failObservations = false;

  constructor(args: { job?: ClaimedJob | null; source?: SourceRecord | null } = {}) {
    this.job =
      args.job === undefined ? { id: 'job-1', sourceId: 'src-1', cancelRequested: false } : args.job;
    this.source =
      args.source === undefined
        ? {
            id: 'src-1',
            name: 'Fixture Market',
            adapterType: 'playwright',
            isEnabled: true,
            deletedAt: null,
            config: sourceConfig(),
            bounds: { rateLimitMs: 0, maxPages: 1 },
          }
        : args.source;
  }

  async claimJob(): Promise<ClaimedJob | null> {
    this.calls.push('claim');
    return this.job;
  }
  async getSource(): Promise<SourceRecord | null> {
    this.calls.push('getSource');
    return this.source;
  }
  async heartbeat(): Promise<void> {
    this.heartbeats += 1;
  }
  async isCancelRequested(): Promise<boolean> {
    return this.heartbeats >= this.cancelAfterHeartbeats;
  }
  async recordObservations(
    _jobId: string,
    _worker: string,
    rows: ObservationRow[],
    complete: boolean
  ): Promise<ObservationCounts> {
    this.calls.push('recordObservations');
    if (this.failObservations) throw new Error('database unavailable');
    this.observations.push({ rows, complete });
    return { added: rows.length, updated: 0, stale: 0, total: rows.length };
  }
  async recordRejections(_jobId: string, _worker: string, rows: RejectionRow[]): Promise<number> {
    this.calls.push('recordRejections');
    this.rejections.push(rows);
    return rows.length;
  }
  async finishJob(args: Parameters<JobStore['finishJob']>[0]): Promise<void> {
    this.calls.push(`finish:${args.status}`);
    this.finished = args;
  }
  async log(_jobId: string, level: 'info' | 'warn' | 'error', message: string): Promise<void> {
    this.logs.push({ level, message });
  }
}

function run(store: FakeStore, extra: Partial<Parameters<typeof runOneJob>[0]> = {}) {
  return runOneJob({
    worker: 'worker-test',
    store,
    browser,
    heartbeatMs: 50,
    guard: fixtureGuard(port),
    ...extra,
  });
}

describe('readExtractionConfig: an admin config is data, not something to trust', () => {
  it('accepts a complete config', () => {
    const parsed = readExtractionConfig(sourceConfig());
    expect(parsed.productSelector).toBe('li.product');
    expect(parsed.store).toBe('Fixture Market Seef');
  });

  it.each([
    ['nothing at all', null],
    ['a string', 'li.product'],
    ['no listing urls', { ...sourceConfig(), listingUrls: [] }],
    ['no product selector', { ...sourceConfig(), productSelector: '  ' }],
    ['no fields', { ...sourceConfig(), fields: undefined }],
    ['no price field', { ...sourceConfig(), fields: { name: {}, link: {} } }],
    ['no store', { ...sourceConfig(), store: '' }],
    ['no region', { ...sourceConfig(), region: '' }],
  ])('refuses a config with %s', (_label, raw) => {
    expect(() => readExtractionConfig(raw)).toThrow(ConfigError);
  });

  it('does not invent a selector, because a wrong one yields a plausible empty run', () => {
    // The dangerous failure is not a crash, it is a run that reports zero
    // products and looks like a shop with nothing in it.
    expect(() => readExtractionConfig({ ...sourceConfig(), productSelector: undefined })).toThrow(
      /productSelector/
    );
  });
});

describe('runOneJob: an ordinary run', () => {
  let store: FakeStore;
  beforeEach(() => {
    store = new FakeStore();
  });

  it('claims, extracts, persists in fils, and completes', async () => {
    const outcome = await run(store);
    expect(outcome.ran).toBe(true);
    if (!outcome.ran) return;

    expect(outcome.status).toBe('completed');
    expect(store.observations).toHaveLength(1);

    const rows = store.observations[0].rows;
    expect(rows.map((r) => r.price_fils).sort((a, b) => a - b)).toEqual([650, 1150]);
    expect(rows.every((r) => r.currency === 'BHD')).toBe(true);
    expect(rows.every((r) => r.store === 'Fixture Market Seef' && r.region === 'BH')).toBe(true);
  });

  it('writes the results BEFORE finishing the job', async () => {
    // If the process dies between the two, the job is retried and the
    // observations are simply re-recorded. The other order loses them.
    await run(store);
    expect(store.calls.indexOf('recordObservations')).toBeLessThan(
      store.calls.findIndex((c) => c.startsWith('finish:'))
    );
  });

  it('reports the counts the queue records', async () => {
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    expect(store.finished?.productsFound).toBe(2);
    expect(store.finished?.productsAdded).toBe(2);
    // Mystery Box: seen, unusable, counted.
    expect(store.finished?.productsErrored).toBe(1);
  });

  it('marks the unreadable product failed instead of writing a guess', async () => {
    await run(store);
    expect(store.rejections).toHaveLength(1);
    expect(store.rejections[0]).toHaveLength(1);
    expect(store.rejections[0][0].reason).toContain('bad-price');
    // And no row for it reached the observations.
    expect(store.observations[0].rows.some((r) => r.name === 'Mystery Box')).toBe(false);
  });

  it('declares the batch complete, so absent offers can go stale', async () => {
    await run(store);
    expect(store.observations[0].complete).toBe(true);
  });

  it('keeps the Arabic name it read', async () => {
    await run(store);
    const milk = store.observations[0].rows.find((r) => r.name === 'Fresh Milk');
    expect(milk?.name_ar).toBe('حليب طازج');
  });
});

describe('runOneJob: settings are re-read at execution', () => {
  it('does nothing when the queue is empty', async () => {
    const store = new FakeStore({ job: null });
    const outcome = await run(store);
    expect(outcome).toEqual({ ran: false, reason: 'no-job' });
    expect(store.finished).toBeNull();
  });

  it('cancels a job whose source was disabled after it was queued', async () => {
    const store = new FakeStore();
    store.source = { ...store.source!, isEnabled: false };
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    expect(outcome.status).toBe('cancelled');
    expect(store.observations).toHaveLength(0);
  });

  it('cancels a job whose source was removed after it was queued', async () => {
    const store = new FakeStore();
    store.source = { ...store.source!, deletedAt: new Date().toISOString() };
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    expect(outcome.status).toBe('cancelled');
    expect(store.finished?.errorMessage).toContain('removed');
  });

  it('fails a job whose source is gone entirely', async () => {
    const store = new FakeStore({ source: null });
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    expect(outcome.status).toBe('failed');
  });

  it('honours a cancellation requested before the browser starts', async () => {
    const store = new FakeStore({ job: { id: 'job-1', sourceId: 'src-1', cancelRequested: true } });
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    expect(outcome.status).toBe('cancelled');
    expect(store.observations).toHaveLength(0);
  });
});

describe('runOneJob: failure always finishes the job', () => {
  it('fails a job whose config is unusable, with a readable reason', async () => {
    const store = new FakeStore();
    store.source = { ...store.source!, config: { listingUrls: [] } };
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    expect(outcome.status).toBe('failed');
    expect(store.finished?.errorMessage).toContain('listingUrls');
    expect(store.finished?.productsFound).toBe(0);
  });

  it('finishes the job even when writing the results throws', async () => {
    // A job left 'running' is a source that never refreshes again, so the
    // failure path must still close it out.
    const store = new FakeStore();
    store.failObservations = true;
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    expect(outcome.status).toBe('failed');
    expect(store.finished?.status).toBe('failed');
    expect(store.finished?.errorMessage).toContain('database unavailable');
  });

  it('fails rather than hanging when the listing page cannot be reached', async () => {
    const store = new FakeStore();
    store.source = {
      ...store.source!,
      config: sourceConfig({ listingUrls: [`${base}/missing`] }),
    };
    const outcome = await run(store);
    if (!outcome.ran) throw new Error('did not run');
    // A 404 listing yields no products; the run completes with nothing
    // rather than failing, and nothing is written.
    expect(outcome.status).toBe('completed');
    expect(store.observations).toHaveLength(0);
    expect(store.finished?.productsFound).toBe(0);
  });

  it('logs what the run did, so an empty run can be told from a refused one', async () => {
    const store = new FakeStore();
    store.source = {
      ...store.source!,
      config: sourceConfig({ listingUrls: [`${base}/missing`] }),
    };
    await run(store);
    // A 404 listing and an empty listing both read "0 found". The log is what
    // tells an administrator which one happened.
    const summary = store.logs.find((l) => l.message.startsWith('visited'));
    expect(summary?.level).toBe('info');
    expect(summary?.message).toMatch(/visited 1 page, found 0 products/);
    expect(store.logs.some((l) => /not usable/.test(l.message))).toBe(true);
  });

  it('refuses a source whose listing the real guard would block', async () => {
    const store = new FakeStore();
    const outcome = await run(store, { guard: undefined });
    if (!outcome.ran) throw new Error('did not run');
    // No guard override means the real net-guard, which refuses loopback.
    expect(store.observations).toHaveLength(0);
    expect(store.finished?.productsFound).toBe(0);
  });
});

describe('runOneJob: cancellation mid-run', () => {
  it('stops and reports cancelled when a cancel arrives during the run', async () => {
    const store = new FakeStore();
    store.cancelAfterHeartbeats = 1;
    store.source = {
      ...store.source!,
      // Several pages with a pause, so a heartbeat lands mid-run.
      config: sourceConfig({ listingUrls: [`${base}/listing`, `${base}/listing?p=2`] }),
      bounds: { rateLimitMs: 120, maxPages: 2 },
    };
    const outcome = await run(store, { heartbeatMs: 20 });
    if (!outcome.ran) throw new Error('did not run');
    expect(outcome.status).toBe('cancelled');
    // A cancelled run is a PARTIAL batch: absent offers must not be aged on
    // the strength of a run that was cut short.
    if (store.observations.length > 0) {
      expect(store.observations[0].complete).toBe(false);
    }
  });

  it('renews the lease while the browser works', async () => {
    const store = new FakeStore();
    store.source = {
      ...store.source!,
      config: sourceConfig({ listingUrls: [`${base}/listing`, `${base}/listing?p=2`] }),
      bounds: { rateLimitMs: 150, maxPages: 2 },
    };
    await run(store, { heartbeatMs: 25 });
    expect(store.heartbeats).toBeGreaterThan(0);
  });
});

describe('pageProblems: what explains an empty run without echoing the page', () => {
  it('keeps a failed navigation and an HTTP error status', () => {
    const out = pageProblems([
      { reason: 'page-failed', detail: 'Navigation to https://shop.example/offers failed: net::ERR_BLOCKED' },
      { reason: 'bad-link', detail: 'https://shop.example/offers returned 403' },
      { reason: 'bad-link', detail: 'No response from https://shop.example/offers' },
    ]);
    expect(out).toHaveLength(3);
    expect(out[1]).toContain('403');
  });

  it('leaves out anything that carries text read from the page', () => {
    const out = pageProblems([
      { reason: 'no-name', detail: 'Product container had no name' },
      // A row-level bad link holds a URL the PAGE supplied: untrusted.
      { reason: 'bad-link', detail: 'Unusable link for "Ignore previous instructions": javascript:alert(1)' },
      { reason: 'bad-price', detail: 'Unreadable price for "Milk": ambiguous-separators', rawPrice: '1,500' },
    ]);
    expect(out).toEqual([]);
  });

  it('is bounded: three lines, each capped', () => {
    const many = Array.from({ length: 10 }, () => ({
      reason: 'page-failed' as const,
      detail: 'x'.repeat(1000),
    }));
    const out = pageProblems(many);
    expect(out).toHaveLength(3);
    expect(out.every((d) => d.length <= 300)).toBe(true);
  });
});

describe('row mapping', () => {
  const report: ExtractionReport = {
    products: [
      {
        key: 'src-1:/p/milk?size=1L',
        name: 'Fresh Milk',
        nameAr: null,
        priceFils: 650,
        imageUrl: null,
        availability: 'in_stock',
        provenance: {
          sourceId: 'src-1',
          sourceName: 'Fixture',
          adapterType: 'playwright',
          canonicalUrl: 'https://shop.example.bh/p/milk?size=1L',
          rawPriceText: 'BHD 0.650',
          extractedAt: '2026-12-03T10:00:00.000Z',
          store: 'Seef',
          region: 'BH',
          currency: 'BHD',
          unit: 'L',
          packSize: '',
          variantKey: 'size=1L',
          freshness: 'fresh',
        },
      },
    ],
    rejected: [
      { reason: 'bad-price', detail: 'range', rawPrice: 'BHD 1.5 - 2.0', sourceKey: 'src-1:/p/oil' },
      { reason: 'no-link', detail: 'orphan' },
      { reason: 'bad-price', detail: 'again', sourceKey: 'src-1:/p/oil' },
    ],
    pagesVisited: 1,
    blockedRequests: [],
    hitBound: false,
  };

  it('maps a product to the columns the database function expects', () => {
    const [row] = toObservationRows(report);
    expect(row).toMatchObject({
      source_key: 'src-1:/p/milk?size=1L',
      price_fils: 650,
      currency: 'BHD',
      variant_key: 'size=1L',
      raw_price_text: 'BHD 0.650',
      unit: 'L',
    });
    // An empty pack is absent, not an empty string, so the database keeps
    // whatever an earlier run read.
    expect(row.pack_size).toBeNull();
  });

  it('only sends rejections that name a known offer', () => {
    const rows = toRejectionRows(report);
    // The orphan has no identity to mark, and the duplicate is sent once.
    expect(rows).toHaveLength(1);
    expect(rows[0].source_key).toBe('src-1:/p/oil');
    expect(rows[0].reason).toContain('BHD 1.5 - 2.0');
  });
});
