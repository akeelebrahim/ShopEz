import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Link } from 'react-router-dom';
import {
  Package, Globe, Activity, ListChecks, ArrowRight, Plus,
  AlertCircle, CheckCircle2, Clock, RefreshCw, XCircle,
} from 'lucide-react';
import { formatRelativeTime } from '@/lib/utils';
import { listRecentJobs, listSources, type ScrapeJobRow, type ScrapeSource } from '@/lib/sources';
import { countOffers } from '@/lib/offers';
import { listVisibleLists } from '@/lib/lists';

const SOURCE_STATUS: Record<string, { label: string; dot: string }> = {
  idle: { label: 'Idle', dot: 'bg-primary-500' },
  running: { label: 'Running', dot: 'bg-primary-500 animate-pulse' },
  error: { label: 'Error', dot: 'bg-accent' },
};

function JobIcon({ status }: { status: ScrapeJobRow['status'] }) {
  if (status === 'completed') return <CheckCircle2 className="w-5 h-5 text-primary-700" aria-hidden="true" />;
  if (status === 'failed') return <AlertCircle className="w-5 h-5 text-accent" aria-hidden="true" />;
  if (status === 'running') return <RefreshCw className="w-5 h-5 text-primary-700 animate-spin" aria-hidden="true" />;
  if (status === 'cancelled') return <XCircle className="w-5 h-5 text-muted-foreground" aria-hidden="true" />;
  return <Clock className="w-5 h-5 text-warning" aria-hidden="true" />;
}

function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />
      ))}
    </div>
  );
}

export function AdminPage() {
  // Every figure on this page is read from the database. The list count is
  // deliberately "lists you can see", not a system-wide total: being an admin
  // does not grant access to other people's private lists, and a number that
  // implied otherwise would be wrong.
  const [sources, setSources] = React.useState<ScrapeSource[]>([]);
  const [recentJobs, setRecentJobs] = React.useState<ScrapeJobRow[]>([]);
  const [offerCount, setOfferCount] = React.useState<number | null>(null);
  const [visibleLists, setVisibleLists] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [s, j, offers, lists] = await Promise.all([
          listSources(),
          listRecentJobs(10),
          countOffers(),
          listVisibleLists(),
        ]);
        if (cancelled) return;
        setSources(s);
        setRecentJobs(j);
        setOfferCount(offers);
        setVisibleLists(lists.length);
      } catch (e) {
        if (!cancelled) setLoadError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const totalSources = sources.length;
  const activeSources = sources.filter(s => s.is_enabled).length;
  const sourceName = (id: string) => sources.find(s => s.id === id)?.name ?? 'a removed source';
  const completedJobs = recentJobs.filter(j => j.status === 'completed').length;

  const stats = [
    { label: 'Prices seen', value: offerCount === null ? '—' : String(offerCount), icon: Package },
    { label: 'Active websites', value: loading ? '—' : `${activeSources}/${totalSources}`, icon: Globe },
    { label: 'Recent runs completed', value: loading ? '—' : `${completedJobs}/${recentJobs.length}`, icon: Activity },
    { label: 'Lists you can see', value: visibleLists === null ? '—' : String(visibleLists), icon: ListChecks },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <section className="rounded-2xl bg-primary-800 text-white p-5 sm:p-7">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5">
          <div className="min-w-0">
            <p className="text-sm text-primary-200">Administration</p>
            <h1 className="mt-1 text-3xl sm:text-4xl font-semibold">Control room</h1>
            <p className="mt-2 text-sm text-primary-100 max-w-prose">
              Shopping websites, price refreshes and what the worker has collected.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="bg-background text-primary-800 hover:bg-primary-50 h-11">
              <Link to="/admin/sources">
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                Add a website
              </Link>
            </Button>
            <Button
              variant="ghost"
              asChild
              className="h-11 border border-white/25 text-white hover:bg-white/10 hover:text-white"
            >
              <Link to="/admin/sources">
                <RefreshCw className="w-4 h-4 mr-2" aria-hidden="true" />
                Manage refreshes
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {loadError && (
        <Card className="border-accent/30" role="alert">
          <CardContent className="p-4 flex items-start gap-3 text-sm text-accent">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </CardContent>
        </Card>
      )}

      <Card>
        <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border [&>div:nth-child(2n)]:border-l [&>div:nth-child(2n)]:border-border lg:[&>div:nth-child(2n)]:border-l-0">
          {stats.map(({ label, value, icon: Icon }) => (
            <div key={label} className="p-4 sm:p-5">
              <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                <Icon className="w-4 h-4 text-primary-600" aria-hidden="true" />
                {label}
              </dt>
              <dd className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold tabular-nums tracking-tight">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base">Shopping websites</CardTitle>
          <Button variant="ghost" size="sm" asChild className="min-h-11">
            <Link to="/admin/sources">
              Manage <ArrowRight className="w-4 h-4 ml-1" aria-hidden="true" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading && <RowsSkeleton rows={2} />}
          {!loading && !loadError && sources.length === 0 && (
            <p className="text-sm text-muted-foreground">No shopping websites configured yet.</p>
          )}
          {sources.map(source => {
            const status = SOURCE_STATUS[source.status] ?? { label: source.status, dot: 'bg-border' };
            return (
              <div
                key={source.id}
                className="flex items-start gap-3 p-3 sm:p-4 rounded-xl border border-border"
              >
                <span className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${status.dot}`} aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold">{source.name}</h3>
                    <Badge variant={source.is_enabled ? 'success' : 'secondary'}>
                      {source.is_enabled ? 'Enabled' : 'Disabled'}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{status.label}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 break-all">{source.base_url}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Last sync {source.last_sync_at ? formatRelativeTime(source.last_sync_at) : 'never'}
                    {' \u00b7 '}every {source.scrape_frequency_hours}h ({source.schedule_timezone})
                  </p>
                </div>
                <Button variant="outline" size="sm" asChild className="min-h-11 shrink-0">
                  <Link to="/admin/sources">Manage</Link>
                </Button>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Recent refresh runs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {loading && <RowsSkeleton rows={3} />}
          {!loading && recentJobs.length === 0 && (
            <p className="text-sm text-muted-foreground">No refreshes have run yet.</p>
          )}
          {recentJobs.map(job => (
            <div key={job.id} className="flex items-start gap-3 p-3 rounded-xl border border-border">
              <div className="mt-0.5">
                <JobIcon status={job.status} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium">{sourceName(job.source_id)}</span>
                  <Badge variant={job.status === 'completed' ? 'success' : job.status === 'failed' ? 'error' : 'info'}>
                    {job.status}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Found {job.products_found} {'\u00b7'} Added {job.products_added} {'\u00b7'} Updated {job.products_updated}
                  {job.products_errored > 0 && (
                    <span className="text-accent"> {'\u00b7'} Errors {job.products_errored}</span>
                  )}
                </p>
                {job.error_message && (
                  <p className="text-xs text-accent mt-0.5 break-words">{job.error_message}</p>
                )}
              </div>
              <span className="text-xs text-muted-foreground shrink-0">
                {formatRelativeTime(job.completed_at ?? job.started_at ?? job.due_at)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
