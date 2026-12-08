// ===========================================
// Source administration, against the real database
// ===========================================
//
// Every call here goes to Supabase as the signed-in administrator, under the
// policies in migrations 002, 003 and 004. Nothing in this file decides who
// may do what: the database does, and a refusal arrives as an error. A UI
// check would only hide the button.
//
// What this file deliberately cannot do:
//
//  * It cannot scrape. Requesting a refresh queues a job; the worker runs
//    it. A browser must never fetch a shop page itself — it has no way to
//    pin a resolved address and its requests carry the user's own network
//    position.
//  * It cannot write a price. scraped_offers grants client roles SELECT
//    only, so an attempt would be refused outright.
//  * It cannot delete a source. admin_remove_source soft-deletes, so the
//    prices and history gathered from it survive.

import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase/client';
import { formatFils } from './money';

export interface ScrapeSource {
  id: string;
  name: string;
  base_url: string;
  adapter_type: string;
  is_enabled: boolean;
  scrape_frequency_hours: number;
  schedule_timezone: string;
  status: string;
  last_sync_at: string | null;
  next_run_at: string | null;
  max_pages: number;
  max_products: number;
  rate_limit_ms: number;
  config: unknown;
}

export interface ScrapeJobRow {
  id: string;
  source_id: string;
  status: string;
  trigger_type: string;
  attempts: number;
  due_at: string;
  started_at: string | null;
  completed_at: string | null;
  products_found: number;
  products_added: number;
  products_updated: number;
  products_errored: number;
  error_message: string | null;
  cancel_requested: boolean;
}

export interface OfferSummary {
  sourceId: string;
  total: number;
  fresh: number;
  stale: number;
  failed: number;
  /** Most recent confirmed price, for a sanity check that fils are right. */
  sampleLabel: string | null;
}

export class SourceAdminError extends Error {}

function fail(what: string, error: { message: string } | null): void {
  if (error) throw new SourceAdminError(`${what}: ${error.message}`);
}

export async function listSources(): Promise<ScrapeSource[]> {
  const { data, error } = await supabase
    .from('product_sources')
    .select(
      'id, name, base_url, adapter_type, is_enabled, scrape_frequency_hours, schedule_timezone, status, last_sync_at, next_run_at, max_pages, max_products, rate_limit_ms, config'
    )
    .is('deleted_at', null)
    .order('name');
  fail('Could not load sources', error);
  return (data ?? []) as unknown as ScrapeSource[];
}

export async function listRecentJobs(limit = 20): Promise<ScrapeJobRow[]> {
  const { data, error } = await supabase
    .from('scraping_jobs')
    .select(
      'id, source_id, status, trigger_type, attempts, due_at, started_at, completed_at, products_found, products_added, products_updated, products_errored, error_message, cancel_requested'
    )
    .order('created_at', { ascending: false })
    .limit(limit);
  fail('Could not load jobs', error);
  return (data ?? []) as unknown as ScrapeJobRow[];
}

/**
 * Counts offers per source by freshness.
 *
 * Counted in the client over a bounded selection rather than with a view,
 * because a view would need its own policy and this screen is an
 * administrator looking at tens of sources, not a hot path.
 */
export async function summariseOffers(): Promise<Map<string, OfferSummary>> {
  const { data, error } = await supabase
    .from('scraped_offers')
    .select('source_id, freshness, price_fils, price_confirmed_at')
    .order('price_confirmed_at', { ascending: false })
    .limit(5000);
  fail('Could not load offers', error);

  const out = new Map<string, OfferSummary>();
  for (const row of (data ?? []) as unknown as {
    source_id: string;
    freshness: string;
    price_fils: number | null;
  }[]) {
    const current =
      out.get(row.source_id) ??
      ({ sourceId: row.source_id, total: 0, fresh: 0, stale: 0, failed: 0, sampleLabel: null } as OfferSummary);
    current.total += 1;
    if (row.freshness === 'fresh') current.fresh += 1;
    else if (row.freshness === 'stale') current.stale += 1;
    else if (row.freshness === 'failed') current.failed += 1;
    if (current.sampleLabel === null && typeof row.price_fils === 'number') {
      // Shown so a wrong unit is obvious at a glance: 0.650 is right, 650 is not.
      current.sampleLabel = formatFils(row.price_fils);
    }
    out.set(row.source_id, current);
  }
  return out;
}

export interface SourceInput {
  name: string;
  base_url: string;
  adapter_type: string;
  scrape_frequency_hours: number;
  is_enabled: boolean;
  max_pages: number;
  max_products: number;
  rate_limit_ms: number;
  /** The extraction config as typed. Stored as JSONB and validated by the worker. */
  config: unknown;
}

export async function createSource(input: SourceInput): Promise<string> {
  const { data, error } = await supabase.from('product_sources').insert(input).select('id').single();
  fail('Could not add the source', error);
  return (data as unknown as { id: string }).id;
}

export async function updateSource(id: string, changes: Partial<SourceInput>): Promise<void> {
  const { error } = await supabase.from('product_sources').update(changes).eq('id', id);
  fail('Could not save the source', error);
}

export async function setSourceEnabled(id: string, isEnabled: boolean): Promise<void> {
  // Disabling takes effect at execution too: a job already queued for a
  // disabled source is cancelled by the worker rather than run.
  await updateSource(id, { is_enabled: isEnabled });
}

/**
 * Removes a source without losing what it gathered.
 *
 * admin_remove_source sets deleted_at and disables the source, so no future
 * refresh is scheduled while the prices and their history stay readable.
 * There is no hard delete, on purpose.
 */
export async function removeSource(id: string): Promise<void> {
  const { error } = await supabase.rpc('admin_remove_source', { p_source_id: id });
  fail('Could not remove the source', error);
}

/**
 * Queues a refresh now. Returns the job id.
 *
 * Idempotent within the minute, so a double-clicked button yields one job,
 * and if a job for the source is already pending or running that job's id
 * comes back instead of an error.
 */
export async function requestRefresh(sourceId: string): Promise<string> {
  const { data, error } = await supabase.rpc('request_scrape', {
    p_source_id: sourceId,
    p_trigger_type: 'manual',
  });
  fail('Could not queue a refresh', error);
  return data as unknown as string;
}

export type WorkerStart =
  | { started: true }
  // `needsSetup` is true when the trigger itself is unavailable (function not
  // deployed, secrets missing, GitHub refusing), as opposed to "nothing to do".
  | { started: false; reason: string; needsSetup: boolean };

/**
 * Asks the trigger-worker function to start the scrape worker now.
 *
 * Never throws: the job is already queued and will still be picked up by the
 * daily run, so a failure here is reported to the caller, not treated as a
 * failed refresh.
 */
export async function startWorker(): Promise<WorkerStart> {
  try {
    const { data, error } = await supabase.functions.invoke('trigger-worker', { method: 'POST' });
    if (error) {
      if (error instanceof FunctionsFetchError) {
        return {
          started: false,
          needsSetup: true,
          reason: 'the trigger-worker Edge Function is not deployed or cannot be reached',
        };
      }
      if (error instanceof FunctionsHttpError) {
        const body = (await error.context.json().catch(() => null)) as { error?: string } | null;
        return { started: false, needsSetup: true, reason: body?.error ?? error.message };
      }
      return { started: false, needsSetup: true, reason: error.message };
    }
    const result = data as { dispatched?: boolean; reason?: string } | null;
    if (result?.dispatched) return { started: true };
    return { started: false, needsSetup: false, reason: result?.reason ?? 'The worker was not started' };
  } catch (e) {
    return { started: false, needsSetup: true, reason: (e as Error).message };
  }
}

/**
 * Force scrape: queues a refresh for every enabled source, then starts the
 * worker. Re-queuing is idempotent, so a source that already has a pending or
 * running job keeps that job rather than getting a second one.
 */
export async function scrapeAllNow(sources: { id: string; is_enabled: boolean }[]): Promise<{
  queued: number;
  failed: number;
  worker: WorkerStart;
}> {
  const enabled = sources.filter((s) => s.is_enabled);
  const results = await Promise.allSettled(enabled.map((s) => requestRefresh(s.id)));
  const queued = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.length - queued;
  const worker = queued > 0 ? await startWorker() : { started: false as const, needsSetup: false, reason: 'No job was queued' };
  return { queued, failed, worker };
}

export async function cancelJob(jobId: string): Promise<void> {
  const { error } = await supabase.rpc('request_scrape_cancellation', { p_job_id: jobId });
  fail('Could not cancel the job', error);
}

export async function listJobLogs(jobId: string, limit = 50) {
  const { data, error } = await supabase
    .from('scraping_logs')
    .select('level, message, details, created_at')
    .eq('job_id', jobId)
    .order('created_at', { ascending: false })
    .limit(limit);
  fail('Could not load the job log', error);
  return (data ?? []) as unknown as {
    level: string;
    message: string;
    details: unknown;
    created_at: string;
  }[];
}
