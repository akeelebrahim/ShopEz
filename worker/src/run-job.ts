// ===========================================
// One scrape job, start to finish
// ===========================================
//
// This is the seam between the durable queue in migration 003/004 and the
// browser work in extract.ts. It does not know about Supabase: everything it
// needs from the database arrives through JobStore, so the whole run can be
// tested against a fake store without a Postgres or a network.
//
// The order of operations is the part that matters, and it is driven by one
// rule from the brief: NEVER ASSUME BACKGROUND WORK SURVIVES. The worker may
// be killed between any two statements here, so:
//
//  * The job is claimed with a lease before any browser starts. A worker that
//    dies mid-run loses its lease and the job returns to the queue.
//  * The lease is renewed while the browser works, so a slow but healthy run
//    is not reclaimed underneath itself.
//  * Results are written BEFORE the job is finished. If the process dies
//    between the two, the job is retried and the observations are simply
//    re-recorded, which is idempotent on (source_id, source_key).
//  * The job is always finished, including when extraction threw. A job left
//    'running' is a source that never refreshes again.
//
// Authorization and settings are re-read here, at execution, rather than
// trusted from whenever the job was queued. A source disabled or removed an
// hour ago must not be scraped now.

import type { Browser } from 'playwright';
import { newIsolatedContext } from './browser.ts';
import {
  DEFAULT_BOUNDS,
  extractFromSource,
  type ExtractionBounds,
  type ExtractionReport,
  type SourceExtractionConfig,
} from './extract.ts';

/** A source as the worker needs it, re-read at execution time. */
export interface SourceRecord {
  id: string;
  name: string;
  adapterType: string;
  isEnabled: boolean;
  deletedAt: string | null;
  /** The admin-entered extraction config, from product_sources.config. */
  config: unknown;
  bounds: Partial<ExtractionBounds>;
}

export interface ClaimedJob {
  id: string;
  sourceId: string;
  cancelRequested: boolean;
}

/** One observation, in the shape record_scrape_observations expects. */
export interface ObservationRow {
  source_key: string;
  product_url: string;
  variant_key: string;
  name: string;
  name_ar: string | null;
  image_url: string | null;
  unit: string | null;
  pack_size: string | null;
  store: string;
  region: string;
  availability: string;
  price_fils: number;
  currency: 'BHD';
  raw_price_text: string | null;
  extracted_at: string;
}

export interface RejectionRow {
  source_key: string;
  reason: string;
}

export interface ObservationCounts {
  added: number;
  updated: number;
  stale: number;
  total: number;
}

/**
 * Everything this runner needs from the database. Each method maps to one
 * function from migration 003 or 004 and is called as the privileged worker.
 */
export interface JobStore {
  claimJob(worker: string, leaseSeconds: number): Promise<ClaimedJob | null>;
  getSource(sourceId: string): Promise<SourceRecord | null>;
  heartbeat(jobId: string, worker: string, leaseSeconds: number): Promise<void>;
  isCancelRequested(jobId: string): Promise<boolean>;
  recordObservations(
    jobId: string,
    worker: string,
    rows: ObservationRow[],
    complete: boolean
  ): Promise<ObservationCounts>;
  recordRejections(jobId: string, worker: string, rows: RejectionRow[]): Promise<number>;
  finishJob(args: {
    jobId: string;
    worker: string;
    status: 'completed' | 'failed' | 'cancelled';
    productsFound: number;
    productsAdded: number;
    productsUpdated: number;
    productsErrored: number;
    errorMessage?: string;
  }): Promise<void>;
  log(jobId: string, level: 'info' | 'warn' | 'error', message: string, details?: unknown): Promise<void>;
}

export interface RunJobOptions {
  worker: string;
  store: JobStore;
  browser: Browser;
  leaseSeconds?: number;
  /** How often the lease is renewed and cancellation re-checked. */
  heartbeatMs?: number;
  /** Replaced in tests. Production leaves it unset so the real guard applies. */
  guard?: Parameters<typeof extractFromSource>[1]['guard'];
}

export type RunOutcome =
  | { ran: false; reason: 'no-job' }
  | {
      ran: true;
      jobId: string;
      status: 'completed' | 'failed' | 'cancelled';
      counts: ObservationCounts;
      rejected: number;
      report?: ExtractionReport;
      error?: string;
    };

const DEFAULT_LEASE_SECONDS = 300;
const DEFAULT_HEARTBEAT_MS = 30_000;

export class ConfigError extends Error {}

/**
 * Reads an admin-entered extraction config without trusting it.
 *
 * product_sources.config is JSONB written by an administrator, so it is
 * typed `unknown` here. A malformed config is a configuration error that
 * fails the job with a readable message, not a crash halfway through a
 * browser run — and never a reason to invent defaults for a selector,
 * because a wrong selector silently yields a plausible-looking empty run.
 */
export function readExtractionConfig(raw: unknown): SourceExtractionConfig {
  if (typeof raw !== 'object' || raw === null) {
    throw new ConfigError('Source has no extraction config');
  }
  const c = raw as Record<string, unknown>;

  const listingUrls = Array.isArray(c.listingUrls)
    ? c.listingUrls.filter((u): u is string => typeof u === 'string' && u.length > 0)
    : [];
  if (listingUrls.length === 0) {
    throw new ConfigError('Extraction config lists no listingUrls');
  }
  if (typeof c.productSelector !== 'string' || c.productSelector.trim() === '') {
    throw new ConfigError('Extraction config has no productSelector');
  }
  const fields = c.fields;
  if (typeof fields !== 'object' || fields === null) {
    throw new ConfigError('Extraction config has no fields');
  }
  const f = fields as Record<string, unknown>;
  for (const required of ['name', 'price', 'link']) {
    if (typeof f[required] !== 'object' || f[required] === null) {
      throw new ConfigError(`Extraction config has no ${required} field`);
    }
  }
  if (typeof c.store !== 'string' || c.store.trim() === '') {
    throw new ConfigError('Extraction config has no store');
  }
  if (typeof c.region !== 'string' || c.region.trim() === '') {
    throw new ConfigError('Extraction config has no region');
  }

  const optionalString = (key: string): string | undefined => {
    const v = c[key];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'string' || v.trim() === '') throw new ConfigError(`${key} must be a non-empty string`);
    return v;
  };
  const optionalChoice = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
    const v = c[key];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
      throw new ConfigError(`${key} must be one of: ${allowed.join(', ')}`);
    }
    return v as T;
  };
  const optionalBoolean = (key: string): boolean | undefined => {
    const v = c[key];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'boolean') throw new ConfigError(`${key} must be true or false`);
    return v;
  };

  let maxLoadMoreClicks: number | undefined;
  if (c.maxLoadMoreClicks !== undefined && c.maxLoadMoreClicks !== null) {
    if (typeof c.maxLoadMoreClicks !== 'number' || !Number.isInteger(c.maxLoadMoreClicks) || c.maxLoadMoreClicks < 0) {
      throw new ConfigError('maxLoadMoreClicks must be a whole number of 0 or more');
    }
    maxLoadMoreClicks = Math.min(c.maxLoadMoreClicks, 100);
  }

  let dismissSelectors: string[] | undefined;
  if (c.dismissSelectors !== undefined && c.dismissSelectors !== null) {
    if (!Array.isArray(c.dismissSelectors) || !c.dismissSelectors.every((s) => typeof s === 'string' && s.trim() !== '')) {
      throw new ConfigError('dismissSelectors must be a list of selectors');
    }
    dismissSelectors = (c.dismissSelectors as string[]).slice(0, 10);
  }

  return {
    listingUrls,
    productSelector: c.productSelector,
    fields: f as SourceExtractionConfig['fields'],
    nextPageSelector: typeof c.nextPageSelector === 'string' ? c.nextPageSelector : undefined,
    waitForSelector: typeof c.waitForSelector === 'string' ? c.waitForSelector : undefined,
    scroll: optionalChoice('scroll', ['auto', 'off'] as const),
    loadMoreSelector: optionalString('loadMoreSelector'),
    maxLoadMoreClicks,
    dismissSelectors,
    structuredData: optionalChoice('structuredData', ['auto', 'always', 'off'] as const),
    structuredAssumeBhd: optionalBoolean('structuredAssumeBhd'),
    loadImages: optionalBoolean('loadImages'),
    store: c.store,
    region: c.region,
    defaultUnit: typeof c.defaultUnit === 'string' ? c.defaultUnit : 'piece',
  };
}

/**
 * The rejected rows that describe a page rather than a product: a navigation
 * that failed, a page that gave no response, or an HTTP error status. Their
 * `detail` is built by the extractor from the configured address and a status
 * code. A row-level rejection carries a name or link read OUT of the page, and
 * is deliberately not included.
 */
export function pageProblems(rejected: ExtractionReport['rejected']): string[] {
  return rejected
    .filter(
      (r) =>
        r.reason === 'page-failed' ||
        (r.reason === 'bad-link' && /^(No response from \S+|\S+ returned \d{3})$/.test(r.detail))
    )
    .slice(0, 3)
    .map((r) => r.detail.slice(0, 300));
}

/** Turns extracted products into the rows the database function accepts. */
export function toObservationRows(report: ExtractionReport): ObservationRow[] {
  return report.products.map((p) => ({
    source_key: p.key,
    product_url: p.provenance.canonicalUrl,
    variant_key: p.provenance.variantKey,
    name: p.name,
    name_ar: p.nameAr,
    image_url: p.imageUrl,
    unit: p.provenance.unit,
    pack_size: p.provenance.packSize || null,
    store: p.provenance.store,
    region: p.provenance.region,
    availability: p.availability,
    price_fils: p.priceFils,
    currency: 'BHD' as const,
    raw_price_text: p.provenance.rawPriceText,
    extracted_at: p.provenance.extractedAt,
  }));
}

/**
 * Rejections that name a known offer, so its stored price can be marked
 * failed rather than left looking fresh.
 *
 * A row rejected for having no usable link has no identity to mark, so it is
 * logged and dropped: there is nothing in the database it corresponds to.
 */
export function toRejectionRows(report: ExtractionReport): RejectionRow[] {
  const rows: RejectionRow[] = [];
  const seen = new Set<string>();
  for (const r of report.rejected) {
    if (!r.sourceKey || seen.has(r.sourceKey)) continue;
    seen.add(r.sourceKey);
    rows.push({ source_key: r.sourceKey, reason: `${r.reason}: ${r.rawPrice ?? r.detail}` });
  }
  return rows;
}

/**
 * Claims one job and runs it to completion.
 *
 * Returns {ran: false} when the queue is empty, which is the normal idle
 * case and not a failure.
 */
export async function runOneJob(options: RunJobOptions): Promise<RunOutcome> {
  const { worker, store, browser } = options;
  const leaseSeconds = options.leaseSeconds ?? DEFAULT_LEASE_SECONDS;
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;

  const job = await store.claimJob(worker, leaseSeconds);
  if (!job) return { ran: false, reason: 'no-job' };

  const empty: ObservationCounts = { added: 0, updated: 0, stale: 0, total: 0 };
  let cancelled = job.cancelRequested;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const fail = async (message: string): Promise<RunOutcome> => {
    await store.log(job.id, 'error', message);
    await store.finishJob({
      jobId: job.id,
      worker,
      status: 'failed',
      productsFound: 0,
      productsAdded: 0,
      productsUpdated: 0,
      productsErrored: 0,
      errorMessage: message,
    });
    return { ran: true, jobId: job.id, status: 'failed', counts: empty, rejected: 0, error: message };
  };

  try {
    // Settings and authorization are re-read HERE, not taken from the job.
    const source = await store.getSource(job.sourceId);
    if (!source) {
      return await fail('Source no longer exists');
    }
    if (source.deletedAt !== null) {
      await store.log(job.id, 'warn', 'Source was removed; cancelling the job');
      await store.finishJob({
        jobId: job.id,
        worker,
        status: 'cancelled',
        productsFound: 0,
        productsAdded: 0,
        productsUpdated: 0,
        productsErrored: 0,
        errorMessage: 'Source was removed',
      });
      return { ran: true, jobId: job.id, status: 'cancelled', counts: empty, rejected: 0 };
    }
    if (!source.isEnabled) {
      await store.log(job.id, 'warn', 'Source is disabled; cancelling the job');
      await store.finishJob({
        jobId: job.id,
        worker,
        status: 'cancelled',
        productsFound: 0,
        productsAdded: 0,
        productsUpdated: 0,
        productsErrored: 0,
        errorMessage: 'Source is disabled',
      });
      return { ran: true, jobId: job.id, status: 'cancelled', counts: empty, rejected: 0 };
    }
    if (cancelled) {
      await store.finishJob({
        jobId: job.id,
        worker,
        status: 'cancelled',
        productsFound: 0,
        productsAdded: 0,
        productsUpdated: 0,
        productsErrored: 0,
        errorMessage: 'Cancelled before starting',
      });
      return { ran: true, jobId: job.id, status: 'cancelled', counts: empty, rejected: 0 };
    }

    let config: SourceExtractionConfig;
    try {
      config = readExtractionConfig(source.config);
    } catch (error) {
      return await fail(`Configuration error: ${(error as Error).message}`);
    }

    const bounds: ExtractionBounds = { ...DEFAULT_BOUNDS, ...source.bounds };

    // Renewing the lease is what separates a slow run from a dead one. The
    // same tick re-reads cancellation, so a cancel takes effect within one
    // heartbeat rather than at the end of the run.
    heartbeat = setInterval(() => {
      void (async () => {
        try {
          await store.heartbeat(job.id, worker, leaseSeconds);
          if (await store.isCancelRequested(job.id)) cancelled = true;
        } catch {
          // A failed heartbeat is not fatal on its own: the lease may still
          // be valid. If it is not, the job is reclaimed and this worker's
          // results are refused, which is the correct outcome.
        }
      })();
    }, heartbeatMs);
    heartbeat.unref?.();

    const context = await newIsolatedContext(browser);
    let report: ExtractionReport;
    try {
      report = await extractFromSource(context, {
        sourceId: source.id,
        sourceName: source.name,
        adapterType: source.adapterType,
        config,
        bounds,
        guard: options.guard,
        shouldContinue: () => !cancelled,
      });
    } finally {
      await context.close().catch(() => undefined);
    }

    clearInterval(heartbeat);
    heartbeat = undefined;

    for (const url of report.blockedRequests) {
      await store.log(job.id, 'warn', `The guard refused a request from this source: ${url}`);
    }

    // Results first, then the job. A crash between the two costs a retry,
    // not the data: re-recording the same observations is idempotent.
    const rows = toObservationRows(report);
    const counts = rows.length > 0 ? await store.recordObservations(job.id, worker, rows, !cancelled) : empty;

    const rejections = toRejectionRows(report);
    const marked = rejections.length > 0 ? await store.recordRejections(job.id, worker, rejections) : 0;

    // A run that finds nothing looks the same as a run that was refused. Say
    // which, in the log, so an administrator does not have to guess.
    await store.log(
      job.id,
      'info',
      `visited ${report.pagesVisited} page${report.pagesVisited === 1 ? '' : 's'}, ` +
        `found ${report.products.length} product${report.products.length === 1 ? '' : 's'}` +
        (report.productsWithImage !== undefined ? `, ${report.productsWithImage} with an image` : '') +
        (report.structuredProducts ? `, ${report.structuredProducts} from structured data` : '') +
        (report.blockedRequests.length > 0 ? `, blocked ${report.blockedRequests.length} request(s)` : '') +
        (report.stoppedBecause ? `; stopped: ${report.stoppedBecause}` : '')
    );

    if (report.rejected.length > 0) {
      await store.log(job.id, 'warn', `${report.rejected.length} rows were not usable`, {
        // Reasons only. The rows themselves are untrusted page content and
        // do not belong in a log line.
        reasons: report.rejected.reduce<Record<string, number>>((acc, r) => {
          acc[r.reason] = (acc[r.reason] ?? 0) + 1;
          return acc;
        }, {}),
        // The exception to "reasons only": a failed or refused PAGE. Those
        // details are our own wording about the address that was configured
        // and the status code that came back, never text taken from the page,
        // and they are the one thing that explains an empty run.
        pageProblems: pageProblems(report.rejected),
      });
    }

    const status = cancelled ? 'cancelled' : 'completed';
    await store.finishJob({
      jobId: job.id,
      worker,
      status,
      productsFound: report.products.length,
      productsAdded: counts.added,
      productsUpdated: counts.updated,
      productsErrored: report.rejected.length,
      errorMessage: cancelled ? 'Cancelled mid-run' : report.stoppedBecause,
    });

    return { ran: true, jobId: job.id, status, counts, rejected: marked, report };
  } catch (error) {
    // Anything unhandled still has to finish the job, or this source never
    // refreshes again. finish_scraping_job decides whether that means a
    // retry or a final failure.
    const message = (error as Error).message ?? 'Unknown error';
    try {
      return await fail(`Run failed: ${message}`);
    } catch {
      return { ran: true, jobId: job.id, status: 'failed', counts: empty, rejected: 0, error: message };
    }
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
}
