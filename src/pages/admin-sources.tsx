// ===========================================
// Admin: shopping websites and their refreshes
// ===========================================
//
// This replaces the old /admin/scraper-test page, which ran a simulated
// scrape in the browser and reported invented products as a result. Nothing
// on this screen fabricates anything: every number comes from a table, and
// every button either writes a row the database lets an administrator write
// or queues a job for the worker.
//
// The distinction the screen makes visible, because the brief turns on it:
// QUEUED is not DONE. "Refresh now" creates a job. A job is only work once a
// worker claims it, and if no worker is running the job sits in the queue
// and the screen says so rather than implying a refresh happened.

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHero } from '@/components/ui/page-hero';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { formatRelativeTime } from '@/lib/utils';
import {
  WORKER_RUN_INTERVAL_LABEL,
  WORKER_WORKFLOW_URL,
  formatWorkerRun,
  nextWorkerRun,
} from '@/lib/worker-schedule';
import {
  cancelJob,
  createSource,
  listRecentJobs,
  listJobLogs,
  listSources,
  removeSource,
  requestRefresh,
  scrapeAllNow,
  startWorker,
  setSourceEnabled,
  summariseOffers,
  updateSource,
  type OfferSummary,
  type ScrapeJobRow,
  type ScrapeSource,
} from '@/lib/sources';

const EXAMPLE_CONFIG = `{
  "listingUrls": ["https://example.bh/groceries"],
  "productSelector": "li.product",
  "fields": {
    "name": { "selector": "h3.title" },
    "price": { "selector": "span.price" },
    "link": { "selector": "a", "attr": "href" },
    "image": { "selector": "img", "attr": "src" },
    "unit": { "selector": "span.unit" },
    "availability": { "selector": "span.stock" }
  },
  "nextPageSelector": "a.next",
  "waitForSelector": "li.product",
  "store": "Example Market Seef",
  "region": "BH",
  "defaultUnit": "piece"
}`;

/**
 * Why a run did what it did. The worker writes a log line for every run: the
 * pages it visited, how many products it read, and, when a page was refused or
 * failed, the address and status. An empty run and a refused run both read
 * "0 found", so without this the only way to tell them apart is the database.
 * Loaded on demand, one run at a time.
 */
function RunLog({ jobId }: { jobId: string }) {
  const [open, setOpen] = React.useState(false);
  const [lines, setLines] = React.useState<Awaited<ReturnType<typeof listJobLogs>> | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && lines === null) {
      try {
        setLines(await listJobLogs(jobId, 20));
      } catch (e) {
        setProblem((e as Error).message);
      }
    }
  };

  return (
    <span className="w-full">
      <button
        type="button"
        onClick={() => void toggle()}
        className="min-h-11 px-1 underline text-muted-foreground hover:text-foreground"
        aria-expanded={open}
      >
        {open ? 'Hide why' : 'Why?'}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-snug">
          {problem && <li className="text-accent break-words">{problem}</li>}
          {lines === null && !problem && <li className="text-muted-foreground">Loading…</li>}
          {lines !== null && lines.length === 0 && (
            <li className="text-muted-foreground">This run wrote no log lines.</li>
          )}
          {(lines ?? []).slice().reverse().map((line, i) => (
            <li key={i} className={line.level === 'error' ? 'text-accent' : line.level === 'warn' ? 'text-warning' : ''}>
              {line.message}
              {/* Details are rendered as text, never as markup. */}
              {(line as { details?: unknown }).details ? (
                <span className="block break-words text-muted-foreground">
                  {JSON.stringify((line as { details?: unknown }).details)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

function statusBadge(status: string) {
  const tone =
    status === 'running'
      ? 'bg-primary-50 text-primary-700'
      : status === 'completed'
        ? 'bg-primary-50 text-primary-700'
        : status === 'failed' || status === 'error'
          ? 'bg-accent/10 text-accent'
          : status === 'cancelled'
            ? 'bg-muted text-muted-foreground'
            : 'bg-warning/5 text-warning';
  return <Badge className={tone}>{status}</Badge>;
}

export function AdminSourcesPage() {
  const [sources, setSources] = React.useState<ScrapeSource[]>([]);
  const [jobs, setJobs] = React.useState<ScrapeJobRow[]>([]);
  const [offers, setOffers] = React.useState<Map<string, OfferSummary>>(new Map());
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [removing, setRemoving] = React.useState<ScrapeSource | null>(null);
  const [workerHelp, setWorkerHelp] = React.useState(false);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const [s, j, o] = await Promise.all([listSources(), listRecentJobs(), summariseOffers()]);
      setSources(s);
      setJobs(j);
      setOffers(o);
    } catch (e) {
      // The message is whatever the database said, including a refusal. It
      // is not softened: an administrator needs to know a write was denied.
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const act = async (key: string, work: () => Promise<string | void>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    setWorkerHelp(false);
    try {
      const message = await work();
      if (typeof message === 'string') setNotice(message);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const jobsFor = (sourceId: string) => jobs.filter((j) => j.source_id === sourceId);
  const activeJob = (sourceId: string) =>
    jobsFor(sourceId).find((j) => j.status === 'pending' || j.status === 'running');

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        art="admin"
        title="Shopping websites"
        description="Add a website, set how often it refreshes, and queue a refresh now. The worker does the scraping; this page never fetches a shop page itself."
        top={
          <Link
            to="/admin"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground/70 hover:text-foreground"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Administration
          </Link>
        }
        actions={
          <>
            <Button className="h-11" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
              <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
              Add website
            </Button>
            <Button
              variant="outline"
              className="h-11 bg-background/70"
              disabled={busy !== null || !sources.some((s) => s.is_enabled)}
              onClick={() =>
                void act('scrape-all', async () => {
                  const { queued, failed, worker } = await scrapeAllNow(sources);
                  if (queued === 0) throw new Error('No refresh could be queued, so nothing was scraped.');
                  const count = `${queued} website${queued === 1 ? '' : 's'}`;
                  const partial = failed > 0 ? ` ${failed} could not be queued.` : '';
                  if (worker.started) {
                    return `Scrape started for ${count}. The worker is starting now; nothing has been scraped yet.${partial}`;
                  }
                  setWorkerHelp(worker.needsSetup);
                  return `Queued ${count}, but the worker could not be started (${worker.reason}).${partial}`;
                })
              }
            >
              <Zap className="w-4 h-4 mr-2" aria-hidden="true" />
              Scrape all now
            </Button>
            <Button
              variant="outline"
              className="h-11 bg-background/70"
              onClick={() => void load()}
              disabled={busy !== null}
            >
              <RefreshCw className="w-4 h-4 mr-2" aria-hidden="true" />
              Reload
            </Button>
          </>
        }
      />

      <div aria-live="polite" className="space-y-3 empty:hidden">
        {error && (
          <Card className="border-accent/30" role="alert">
            <CardContent className="p-4 flex items-start gap-3 text-sm text-accent">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </CardContent>
          </Card>
        )}
        {notice && (
          <Card className="border-primary-200 bg-primary-50">
            <CardContent className="p-4 flex items-start gap-3 text-sm text-primary-800">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </CardContent>
          </Card>
        )}
        {workerHelp && (
          <Card className="border-warning/30">
            <CardContent className="p-4 space-y-3 text-sm">
              <p>
                The jobs are queued, but the button that starts the worker is not set up yet. Until it is, start the
                worker by hand: open the workflow, choose <strong>Run workflow</strong>, and it will pick up every
                queued job.
              </p>
              <a
                href={WORKER_WORKFLOW_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 font-medium underline"
              >
                Open the worker workflow
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </a>
              <p className="text-xs text-muted-foreground">
                One-time setup to make this page start it automatically: deploy the <code>trigger-worker</code> Edge
                Function and set its <code>GITHUB_DISPATCH_TOKEN</code> and <code>GITHUB_REPO</code> secrets in
                Supabase.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>
              It will stop refreshing. The prices and price history already collected are kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="min-h-11" onClick={() => setRemoving(null)}>
              Keep it
            </Button>
            <Button
              className="min-h-11 bg-accent text-white hover:bg-accent/90"
              disabled={busy !== null}
              onClick={() => {
                const target = removing;
                if (!target) return;
                setRemoving(null);
                void act(`remove-${target.id}`, async () => {
                  await removeSource(target.id);
                  return `${target.name} removed. Its prices and history are kept.`;
                });
              }}
            >
              Remove website
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {adding && (
        <SourceForm
          onCancel={() => setAdding(false)}
          onSave={async (input) => {
            await act('create', async () => {
              const sourceId = await createSource(input);
              setAdding(false);
              if (!input.is_enabled) return `Added ${input.name}. It is disabled, so nothing will be scraped until you enable it.`;
              // The source exists either way, so a failure to queue the first
              // run is reported rather than thrown.
              try {
                await requestRefresh(sourceId);
              } catch (e) {
                return `Added ${input.name}, but its first refresh could not be queued (${(e as Error).message}). Use Refresh now to retry.`;
              }
              const worker = await startWorker();
              if (worker.started) return `Added ${input.name}. The first scrape is starting now.`;
              setWorkerHelp(worker.needsSetup);
              return `Added ${input.name} and queued its first scrape, but the worker could not be started (${worker.reason}). It will run at the next daily pass.`;
            });
          }}
          busy={busy === 'create'}
        />
      )}

      {loading ? (
        <div className="space-y-4" role="status" aria-label="Loading websites">
          {[0, 1].map((i) => (
            <div key={i} className="h-48 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : sources.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {error
              ? // A load that failed is not an empty list. Saying "none
                // configured" next to an error invites exactly the wrong
                // conclusion, which is that the sources were lost.
                'The list could not be loaded, so what is configured is unknown. The error is above.'
              : 'No websites configured yet. Add one to start collecting prices.'}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {sources.map((source) => {
            const summary = offers.get(source.id);
            const running = activeJob(source.id);
            const recent = jobsFor(source.id).slice(0, 3);
            return (
              <Card key={source.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                      <CardTitle className="text-base flex items-center gap-2">
                        {source.name}
                        {source.is_enabled ? (
                          statusBadge(source.status)
                        ) : (
                          <Badge className="bg-muted text-muted-foreground">disabled</Badge>
                        )}
                      </CardTitle>
                      <p className="text-xs text-muted-foreground mt-1 break-all">{source.base_url}</p>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11"
                        disabled={busy !== null || !source.is_enabled}
                        onClick={() =>
                          void act(`refresh-${source.id}`, async () => {
                            const jobId = await requestRefresh(source.id);
                            const worker = await startWorker();
                            // Queued, not done. Saying otherwise would be the
                            // fabricated success the brief rules out.
                            if (worker.started) {
                              return `Refresh started for ${source.name} (job ${jobId.slice(0, 8)}). The worker is starting now; nothing has been scraped yet.`;
                            }
                            setWorkerHelp(worker.needsSetup);
                            return `Refresh queued for ${source.name} (job ${jobId.slice(0, 8)}), but the worker could not be started (${worker.reason}). It will run at the next daily pass.`;
                          })
                        }
                      >
                        <RefreshCw className="w-4 h-4 mr-2" />
                        Refresh now
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11"
                        disabled={busy !== null}
                        onClick={() =>
                          void act(`toggle-${source.id}`, async () => {
                            await setSourceEnabled(source.id, !source.is_enabled);
                            return source.is_enabled
                              ? `${source.name} is disabled. No future refresh will run, and a queued one will be cancelled.`
                              : `${source.name} is enabled and will refresh on its schedule.`;
                          })
                        }
                      >
                        {source.is_enabled ? (
                          <>
                            <Pause className="w-4 h-4 mr-2" />
                            Disable
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4 mr-2" />
                            Enable
                          </>
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11 min-w-11 text-accent"
                        disabled={busy !== null}
                        aria-label={`Remove ${source.name}`}
                        // Removal keeps the prices; the dialog says so.
                        onClick={() => setRemoving(source)}
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                    <Field label="Every">
                      {source.scrape_frequency_hours} h
                      <span className="text-xs text-muted-foreground block">
                        {source.schedule_timezone}
                      </span>
                    </Field>
                    <Field label="Last completed">
                      {source.last_sync_at ? formatRelativeTime(source.last_sync_at) : 'never'}
                    </Field>
                    <Field label="Next due">
                      {source.next_run_at ? formatRelativeTime(source.next_run_at) : '—'}
                    </Field>
                    <Field label="Prices held">
                      {summary ? (
                        <>
                          {summary.total}
                          <span className="text-xs text-muted-foreground block">
                            {summary.fresh} fresh · {summary.stale} stale · {summary.failed} failed
                            {summary.sampleLabel ? ` · e.g. ${summary.sampleLabel}` : ''}
                          </span>
                        </>
                      ) : (
                        '0'
                      )}
                    </Field>
                  </div>

                  {running && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm">
                      <span className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                        A {running.trigger_type} job is {running.status}
                        {running.status === 'pending' &&
                          ` — waiting for the worker to start. If it does not, the worker also runs ${WORKER_RUN_INTERVAL_LABEL}; next pass about ${formatWorkerRun(nextWorkerRun())}`}
                        {running.cancel_requested && ' (cancellation requested)'}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11 shrink-0"
                        disabled={busy !== null || running.cancel_requested}
                        onClick={() =>
                          void act(`cancel-${running.id}`, async () => {
                            await cancelJob(running.id);
                            return 'Cancellation requested. The worker stops at its next check.';
                          })
                        }
                      >
                        <X className="w-4 h-4 mr-1" />
                        Cancel
                      </Button>
                    </div>
                  )}

                  {recent.length > 0 && (
                    <div className="text-xs space-y-1">
                      <p className="font-medium text-muted-foreground">Recent runs</p>
                      {recent.map((job) => (
                        <div key={job.id} className="flex items-center gap-2 flex-wrap">
                          {statusBadge(job.status)}
                          <span className="text-muted-foreground">
                            {job.trigger_type} ·{' '}
                            {job.completed_at
                              ? formatRelativeTime(job.completed_at)
                              : formatRelativeTime(job.due_at)}
                          </span>
                          <span>
                            {job.products_found} found, {job.products_added} new,{' '}
                            {job.products_updated} updated, {job.products_errored} unusable
                          </span>
                          {job.attempts > 1 && (
                            <span className="text-muted-foreground">attempt {job.attempts}</span>
                          )}
                          {job.error_message && (
                            <span className="text-accent break-all">{job.error_message}</span>
                          )}
                          <RunLog jobId={job.id} />
                        </div>
                      ))}
                    </div>
                  )}

                  <SourceConfigEditor
                    source={source}
                    busy={busy === `config-${source.id}`}
                    onSave={(changes) =>
                      void act(`config-${source.id}`, async () => {
                        await updateSource(source.id, changes);
                        return `Saved ${source.name}. The worker re-reads these settings when it runs.`;
                      })
                    }
                  />
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{children}</p>
    </div>
  );
}

/** Editing an existing source's schedule, bounds and extraction config. */
function SourceConfigEditor({
  source,
  busy,
  onSave,
}: {
  source: ScrapeSource;
  busy: boolean;
  onSave: (changes: Record<string, unknown>) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [hours, setHours] = React.useState(String(source.scrape_frequency_hours));
  const [maxPages, setMaxPages] = React.useState(String(source.max_pages));
  const [rateLimit, setRateLimit] = React.useState(String(source.rate_limit_ms));
  const [configText, setConfigText] = React.useState(() => JSON.stringify(source.config ?? {}, null, 2));
  const [jsonError, setJsonError] = React.useState<string | null>(null);

  if (!open) {
    return (
      <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setOpen(true)}>
        Settings and extraction rules
      </Button>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border bg-muted/30 p-3 sm:p-4">
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="text-sm space-y-1">
          <span className="text-xs text-muted-foreground">Refresh every (hours)</span>
          <Input className="h-11 text-base" value={hours} onChange={(e) => setHours(e.target.value)} inputMode="numeric" />
        </label>
        <label className="text-sm space-y-1">
          <span className="text-xs text-muted-foreground">Max pages per run</span>
          <Input className="h-11 text-base" value={maxPages} onChange={(e) => setMaxPages(e.target.value)} inputMode="numeric" />
        </label>
        <label className="text-sm space-y-1">
          <span className="text-xs text-muted-foreground">Pause between pages (ms)</span>
          <Input className="h-11 text-base" value={rateLimit} onChange={(e) => setRateLimit(e.target.value)} inputMode="numeric" />
        </label>
      </div>
      <label className="text-sm space-y-1 block">
        <span className="text-xs text-muted-foreground">
          Extraction rules (JSON). The worker validates these and refuses an incomplete set rather
          than guessing a selector.
        </span>
        <textarea
          className="w-full min-h-48 rounded-lg border border-input bg-background p-3 font-mono text-base sm:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={configText}
          onChange={(e) => setConfigText(e.target.value)}
          spellCheck={false}
        />
      </label>
      {jsonError && <p className="text-xs text-accent">{jsonError}</p>}
      <div className="flex gap-2">
        <Button
          size="sm"
          className="min-h-11"
          disabled={busy}
          onClick={() => {
            setJsonError(null);
            let config: unknown;
            try {
              config = JSON.parse(configText);
            } catch (e) {
              setJsonError(`That is not valid JSON: ${(e as Error).message}`);
              return;
            }
            const numbers = {
              scrape_frequency_hours: Number(hours),
              max_pages: Number(maxPages),
              rate_limit_ms: Number(rateLimit),
            };
            // The database has CHECK constraints on all three; catching the
            // obvious case here keeps the error next to the field.
            for (const [key, value] of Object.entries(numbers)) {
              if (!Number.isFinite(value) || value <= 0) {
                setJsonError(`${key.replace(/_/g, ' ')} must be a positive number`);
                return;
              }
            }
            onSave({ ...numbers, config });
          }}
        >
          Save
        </Button>
        <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setOpen(false)} disabled={busy}>
          Close
        </Button>
      </div>
    </div>
  );
}

function SourceForm({
  onSave,
  onCancel,
  busy,
}: {
  onSave: (input: Parameters<typeof createSource>[0]) => void | Promise<void>;
  onCancel: () => void;
  busy: boolean;
}) {
  const [name, setName] = React.useState('');
  const [baseUrl, setBaseUrl] = React.useState('');
  const [hours, setHours] = React.useState('24');
  const [configText, setConfigText] = React.useState(EXAMPLE_CONFIG);
  const [formError, setFormError] = React.useState<string | null>(null);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Add a shopping website</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="text-sm space-y-1">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input className="h-11 text-base" value={name} onChange={(e) => setName(e.target.value)} placeholder="Example Market" />
          </label>
          <label className="text-sm space-y-1">
            <span className="text-xs text-muted-foreground">Website</span>
            <Input className="h-11 text-base"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://example.bh"
            />
          </label>
          <label className="text-sm space-y-1">
            <span className="text-xs text-muted-foreground">Refresh every (hours)</span>
            <Input className="h-11 text-base" value={hours} onChange={(e) => setHours(e.target.value)} inputMode="numeric" />
          </label>
        </div>
        <label className="text-sm space-y-1 block">
          <span className="text-xs text-muted-foreground">Extraction rules (JSON)</span>
          <textarea
            className="w-full min-h-64 rounded-lg border border-input bg-background p-3 font-mono text-base sm:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={configText}
            onChange={(e) => setConfigText(e.target.value)}
            spellCheck={false}
          />
        </label>
        {formError && <p className="text-sm text-accent">{formError}</p>}
        <div className="flex gap-2">
          <Button
            disabled={busy}
            onClick={() => {
              setFormError(null);
              if (name.trim() === '' || baseUrl.trim() === '') {
                setFormError('A name and a website address are needed.');
                return;
              }
              let url: URL;
              try {
                url = new URL(baseUrl.trim());
              } catch {
                setFormError('That website address cannot be read as a URL.');
                return;
              }
              if (url.protocol !== 'https:' && url.protocol !== 'http:') {
                setFormError('Only http and https addresses can be scraped.');
                return;
              }
              let config: unknown;
              try {
                config = JSON.parse(configText);
              } catch (e) {
                setFormError(`The extraction rules are not valid JSON: ${(e as Error).message}`);
                return;
              }
              const frequency = Number(hours);
              if (!Number.isFinite(frequency) || frequency <= 0) {
                setFormError('Refresh hours must be a positive number.');
                return;
              }
              void onSave({
                name: name.trim(),
                base_url: url.toString(),
                adapter_type: 'playwright',
                scrape_frequency_hours: frequency,
                is_enabled: true,
                max_pages: 5,
                max_products: 500,
                rate_limit_ms: 2000,
                config,
              });
            }}
          >
            Add website
          </Button>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          The address and every page it leads to are checked before any connection: private and
          reserved networks are refused, and the worker re-checks each redirect.
        </p>
      </CardContent>
    </Card>
  );
}
