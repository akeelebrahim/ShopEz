// ===========================================
// The JobStore, backed by Supabase
// ===========================================
//
// Every method here calls one function from migration 003 or 004. None of
// them write a table directly, because those functions hold the rules: who
// may write, which worker holds the lease, and that a bad price never
// reaches a column.
//
// This client uses the SERVICE ROLE key, which is why it lives in the worker
// and not in src/. That key must never reach a browser bundle: anything
// under src/ is compiled into the Vite build and every VITE_ value is
// public. The worker reads SUPABASE_SERVICE_ROLE_KEY from its own process
// environment, which is a server-side secret and deliberately not prefixed.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ClaimedJob,
  JobStore,
  ObservationCounts,
  ObservationRow,
  RejectionRow,
  SourceRecord,
} from './run-job.ts';

export interface WorkerEnv {
  supabaseUrl: string;
  serviceRoleKey: string;
}

/**
 * Reads the worker's configuration, failing loudly when it is incomplete.
 *
 * A worker with no key must not start and quietly do nothing: that looks
 * exactly like a worker with an empty queue.
 */
export function readWorkerEnv(env: NodeJS.ProcessEnv = process.env): WorkerEnv {
  const supabaseUrl = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  const missing: string[] = [];
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length > 0) {
    // Names only. The values are secrets and never go in a message.
    throw new Error(`The worker needs ${missing.join(' and ')} in its environment`);
  }
  return { supabaseUrl, serviceRoleKey };
}

export function createServiceClient(env: WorkerEnv): SupabaseClient {
  return createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Raises the postgres error, so a refusal is never mistaken for a success. */
function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  if (result.data === null) throw new Error(`${what}: no data returned`);
  return result.data;
}

export class SupabaseJobStore implements JobStore {
  // A plain field rather than a constructor parameter property: Node's
  // --experimental-strip-types only removes types, and cannot desugar one.
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async claimJob(worker: string, leaseSeconds: number): Promise<ClaimedJob | null> {
    const { data, error } = await this.client.rpc('claim_scraping_job', {
      p_worker: worker,
      p_lease_seconds: leaseSeconds,
    });
    if (error) throw new Error(`claim_scraping_job: ${error.message}`);

    // The function returns the job row, or nothing when the queue is empty.
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !row.id) return null;
    return {
      id: row.id as string,
      sourceId: row.source_id as string,
      cancelRequested: Boolean(row.cancel_requested),
    };
  }

  async getSource(sourceId: string): Promise<SourceRecord | null> {
    const { data, error } = await this.client
      .from('product_sources')
      .select(
        'id, name, adapter_type, is_enabled, deleted_at, config, max_pages, max_products, request_timeout_ms, rate_limit_ms'
      )
      .eq('id', sourceId)
      .maybeSingle();
    if (error) throw new Error(`product_sources: ${error.message}`);
    if (!data) return null;

    return {
      id: data.id as string,
      name: data.name as string,
      adapterType: data.adapter_type as string,
      isEnabled: Boolean(data.is_enabled),
      deletedAt: (data.deleted_at as string | null) ?? null,
      // Admin-entered JSON. readExtractionConfig validates it; nothing here
      // assumes a shape.
      config: data.config as unknown,
      bounds: {
        ...(typeof data.max_pages === 'number' ? { maxPages: data.max_pages } : {}),
        ...(typeof data.max_products === 'number' ? { maxProducts: data.max_products } : {}),
        ...(typeof data.request_timeout_ms === 'number' ? { pageTimeoutMs: data.request_timeout_ms } : {}),
        ...(typeof data.rate_limit_ms === 'number' ? { rateLimitMs: data.rate_limit_ms } : {}),
      },
    };
  }

  async heartbeat(jobId: string, worker: string, leaseSeconds: number): Promise<void> {
    const { error } = await this.client.rpc('heartbeat_scraping_job', {
      p_job_id: jobId,
      p_worker: worker,
      p_lease_seconds: leaseSeconds,
    });
    if (error) throw new Error(`heartbeat_scraping_job: ${error.message}`);
  }

  async isCancelRequested(jobId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('scraping_jobs')
      .select('cancel_requested')
      .eq('id', jobId)
      .maybeSingle();
    if (error) throw new Error(`scraping_jobs: ${error.message}`);
    return Boolean(data?.cancel_requested);
  }

  async recordObservations(
    jobId: string,
    worker: string,
    rows: ObservationRow[],
    complete: boolean
  ): Promise<ObservationCounts> {
    const data = must(
      await this.client.rpc('record_scrape_observations', {
        p_job_id: jobId,
        p_worker: worker,
        p_rows: rows,
        p_complete: complete,
      }),
      'record_scrape_observations'
    ) as { added?: number; updated?: number; stale?: number; total?: number };

    return {
      added: data.added ?? 0,
      updated: data.updated ?? 0,
      stale: data.stale ?? 0,
      total: data.total ?? 0,
    };
  }

  async recordRejections(jobId: string, worker: string, rows: RejectionRow[]): Promise<number> {
    const { data, error } = await this.client.rpc('record_scrape_rejections', {
      p_job_id: jobId,
      p_worker: worker,
      p_rows: rows,
    });
    if (error) throw new Error(`record_scrape_rejections: ${error.message}`);
    return typeof data === 'number' ? data : 0;
  }

  async finishJob(args: Parameters<JobStore['finishJob']>[0]): Promise<void> {
    const { error } = await this.client.rpc('finish_scraping_job', {
      p_job_id: args.jobId,
      p_worker: args.worker,
      p_status: args.status,
      p_products_found: args.productsFound,
      p_products_added: args.productsAdded,
      p_products_updated: args.productsUpdated,
      p_products_errored: args.productsErrored,
      p_error_message: args.errorMessage ?? null,
    });
    if (error) throw new Error(`finish_scraping_job: ${error.message}`);
  }

  async log(
    jobId: string,
    level: 'info' | 'warn' | 'error',
    message: string,
    details?: unknown
  ): Promise<void> {
    // A log line is written best-effort. Losing one must not fail a run that
    // otherwise succeeded, and must never leave a job unfinished.
    const { error } = await this.client.from('scraping_logs').insert({
      job_id: jobId,
      level,
      // Page content can be long and is untrusted; a log line is bounded.
      message: message.slice(0, 2000),
      details: details === undefined ? {} : details,
    });
    if (error) {
      console.warn(`[worker] could not write a log line: ${error.message}`);
    }
  }

  /** Queues whatever is due. Returns how many jobs were created. */
  async enqueueDue(): Promise<number> {
    const { data, error } = await this.client.rpc('enqueue_due_scrapes');
    if (error) throw new Error(`enqueue_due_scrapes: ${error.message}`);
    return typeof data === 'number' ? data : 0;
  }

  /** Returns jobs whose worker died to the queue. */
  async reclaimExpired(): Promise<number> {
    const { data, error } = await this.client.rpc('reclaim_expired_scraping_jobs');
    if (error) throw new Error(`reclaim_expired_scraping_jobs: ${error.message}`);
    return typeof data === 'number' ? data : 0;
  }
}
