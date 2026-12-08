import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Link } from 'react-router-dom';
import {
  Shield, Package, ShoppingCart, Users, Activity, Play,
  AlertCircle, CheckCircle2, Clock, RefreshCw, ExternalLink, Zap
} from 'lucide-react';
import { formatBHD, formatRelativeTime } from '@/lib/utils';
import { listRecentJobs, listSources, type ScrapeJobRow, type ScrapeSource } from '@/lib/sources';
import { countOffers } from '@/lib/offers';
import { listVisibleLists } from '@/lib/lists';

export function AdminPage() {
  // Every figure on this page is read from the database. The list count is
  // deliberately "lists you can see", not a system-wide total: being an admin
  // does not grant access to other people's private lists, and a number that
  // implied otherwise would be wrong.
  const [sources, setSources] = React.useState<ScrapeSource[]>([]);
  const [recentJobs, setRecentJobs] = React.useState<ScrapeJobRow[]>([]);
  const [offerCount, setOfferCount] = React.useState<number | null>(null);
  const [visibleLists, setVisibleLists] = React.useState<number | null>(null);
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
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const totalSources = sources.length;
  const activeSources = sources.filter(s => s.is_enabled).length;
  const sourceName = (id: string) => sources.find(s => s.id === id)?.name ?? 'a removed source';

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Shield className="w-6 h-6 text-primary-600" />
            Administration
          </h1>
          <p className="text-sm text-muted-foreground">Manage products, sources, and system settings</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to="/admin/sources">
              <Zap className="w-4 h-4 mr-2" />
              Websites
            </Link>
          </Button>
          <Button asChild>
            <Link to="/admin/sources">
              <RefreshCw className="w-4 h-4 mr-2" />
              Manage refreshes
            </Link>
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary-50 text-primary-600">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{offerCount ?? '—'}</p>
              <p className="text-xs text-muted-foreground">Prices seen</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary-50 text-primary-700">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{activeSources}/{totalSources}</p>
              <p className="text-xs text-muted-foreground">Active Sources</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary-50 text-primary-700">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{recentJobs.filter(j => j.status === 'completed').length}</p>
              <p className="text-xs text-muted-foreground">Jobs Completed</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-warning/5 text-warning">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{visibleLists ?? '—'}</p>
              <p className="text-xs text-muted-foreground">Lists you can see</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Sources */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Product Sources</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loadError && (
            <p className="text-sm text-accent">{loadError}</p>
          )}
          {!loadError && sources.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No shopping websites configured yet.
            </p>
          )}
          {sources.map(source => (
            <div key={source.id} className="flex items-center gap-4 p-3 rounded-lg border border-border">
              <div className={`w-3 h-3 rounded-full ${
                source.status === 'idle' ? 'bg-primary-500' :
                source.status === 'running' ? 'bg-primary-500 animate-pulse' :
                source.status === 'error' ? 'bg-accent' :
                'bg-border'
              }`} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-medium">{source.name}</h3>
                  <Badge variant={source.is_enabled ? 'success' : 'secondary'}>
                    {source.is_enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">{source.base_url}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Last sync: {source.last_sync_at ? formatRelativeTime(source.last_sync_at) : 'Never'}
                  {' \u2022 '}Frequency: every {source.scrape_frequency_hours}h ({source.schedule_timezone})
                </p>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link to="/admin/sources">
                  <Play className="w-3.5 h-3.5 mr-1" />
                  Manage
                </Link>
              </Button>
            </div>
          ))}
          <Button variant="outline" className="w-full" asChild>
            <Link to="/admin/sources">
              <Package className="w-4 h-4 mr-2" />
              Add a shopping website
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* Recent Scraping Jobs */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Scraping Jobs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {recentJobs.length === 0 && (
            <p className="text-sm text-muted-foreground">No refreshes have run yet.</p>
          )}
          {recentJobs.map(job => (
            <div key={job.id} className="flex items-center gap-3 p-3 rounded-lg border border-border">
              <div>
                {job.status === 'completed' && <CheckCircle2 className="w-5 h-5 text-primary-700" />}
                {job.status === 'failed' && <AlertCircle className="w-5 h-5 text-accent" />}
                {job.status === 'running' && <RefreshCw className="w-5 h-5 text-primary-700 animate-spin" />}
                {(job.status === 'pending' || job.status === 'cancelled') && <Clock className="w-5 h-5 text-warning" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{sourceName(job.source_id)}</span>
                  <Badge variant={job.status === 'completed' ? 'success' : job.status === 'failed' ? 'error' : 'info'}>
                    {job.status}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Found: {job.products_found} • Added: {job.products_added} • Updated: {job.products_updated}
                  {job.products_errored > 0 && <span className="text-accent"> • Errors: {job.products_errored}</span>}
                </p>
                {job.error_message && (
                  <p className="text-xs text-accent mt-0.5">{job.error_message}</p>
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
