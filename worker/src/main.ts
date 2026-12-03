// ===========================================
// The worker process
// ===========================================
//
// Run it with:
//
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run worker
//
// Two modes:
//
//   --once    does one pass and exits, which is what a scheduled invocation
//             (cron, a container job, a timer) wants.
//   default   loops, polling the queue, which is what a long-lived process
//             wants.
//
// Each pass does three things in this order:
//
//   1. reclaim jobs whose worker died, so a crash costs one lease, not a
//      source that never refreshes again;
//   2. queue whatever is due by its own schedule;
//   3. claim and run jobs until the queue is empty or the pass's budget is
//      spent.
//
// The schedule lives in the database, not in this process. A worker that is
// not running does not lose work; it accumulates due sources, and
// next_scrape_slot skips the windows that passed rather than queueing one
// run per missed window.
//
// Concurrency is one job per worker process on purpose. The queue's partial
// unique index already prevents two jobs for one source, and running several
// browsers in one small container is how a worker gets itself killed for
// memory. More throughput means more worker processes, which the queue
// supports: claim_scraping_job uses FOR UPDATE SKIP LOCKED.

import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { launchBrowser } from './browser.ts';
import { runOneJob } from './run-job.ts';
import { SupabaseJobStore, createServiceClient, readWorkerEnv } from './supabase-store.ts';
import { judgeKey } from './key-check.ts';

const POLL_INTERVAL_MS = 30_000;
/** Jobs per pass, so one pass cannot run forever. */
const MAX_JOBS_PER_PASS = 20;

function log(message: string): void {
  console.log(`[worker ${new Date().toISOString()}] ${message}`);
}

export async function runPass(store: SupabaseJobStore, worker: string, browser: Awaited<ReturnType<typeof launchBrowser>>): Promise<number> {
  const reclaimed = await store.reclaimExpired();
  if (reclaimed > 0) log(`reclaimed ${reclaimed} job(s) from a worker that stopped`);

  const queued = await store.enqueueDue();
  if (queued > 0) log(`queued ${queued} source(s) that were due`);

  let ran = 0;
  for (let i = 0; i < MAX_JOBS_PER_PASS; i += 1) {
    const outcome = await runOneJob({ worker, store, browser });
    if (!outcome.ran) break;
    ran += 1;
    log(
      `job ${outcome.jobId} ${outcome.status}: ${outcome.counts.added} added, ` +
        `${outcome.counts.updated} updated, ${outcome.counts.stale} stale` +
        (outcome.error ? ` — ${outcome.error}` : '')
    );
  }
  return ran;
}

async function main(): Promise<void> {
  const once = process.argv.includes('--once');
  const env = readWorkerEnv();

  // Say what the key claims to be before using it. The anon and service-role
  // keys look identical, and mixing them up otherwise surfaces only as a
  // database refusal. The key itself is never logged.
  const verdict = judgeKey(env.serviceRoleKey, env.supabaseUrl);
  log(verdict.summary);
  if (verdict.fatal) throw new Error(verdict.fatal);

  const store = new SupabaseJobStore(createServiceClient(env));
  const worker = `${hostname()}-${randomUUID().slice(0, 8)}`;

  log(`starting as ${worker}${once ? ' for one pass' : ''}`);

  // One browser for the process. Each job gets its own isolated context, so
  // nothing is shared between sources; launching a browser per job would
  // cost a second or two every time for no isolation gain.
  const browser = await launchBrowser();

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log(`${signal} received; finishing the current job then stopping`);
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  try {
    for (;;) {
      try {
        const ran = await runPass(store, worker, browser);
        if (once) break;
        if (stopping) break;
        // Nothing to do: wait before asking again. Something to do: ask
        // again at once, because the queue may hold more.
        if (ran === 0) {
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        }
      } catch (error) {
        // A pass that fails must not kill the process: the database may be
        // briefly unreachable and the next pass should try again. A job the
        // worker was holding is covered by its lease expiring.
        const message = (error as Error).message;
        log(`pass failed: ${message}`);
        if (/only the server may/i.test(message)) {
          // The key says it is service_role (checked at startup), yet the
          // database still does not recognise the server. That is a database
          // problem, not a key problem.
          log(
            'the key claims to be service_role, so the database is not recognising it: ' +
              'migration 007_service_role_detection.sql is probably not applied to this project'
          );
        }
        if (once) throw error;
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }
      if (stopping) break;
    }
  } finally {
    await browser.close().catch(() => undefined);
    log('stopped');
  }
}

// Only runs when this file is the entry point, so importing it in a test
// does not start a worker.
if (process.argv[1]?.endsWith('main.ts') || process.argv[1]?.endsWith('main.js')) {
  main().catch((error: unknown) => {
    console.error(`[worker] fatal: ${(error as Error).message}`);
    process.exit(1);
  });
}
