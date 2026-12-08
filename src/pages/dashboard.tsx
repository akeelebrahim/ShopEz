// The dashboard reads the same data as the screens it links to: visible
// lists with their real item counts, the caller's own notifications, and the
// prices a worker has actually observed. Nothing here is a sample, and a tile
// that has nothing to show says so rather than showing a zero that looks like
// a measurement.

import React from 'react';
import { Link } from 'react-router-dom';
import {
  ListChecks, ShoppingCart, TrendingUp, Package, Plus,
  ArrowRight, Clock, Users, CheckCircle2, AlertCircle
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { formatBHD, formatRelativeTime } from '@/lib/utils';
import { useAuth } from '@/contexts/auth-context';
import { useAsync } from '@/lib/use-async';
import { listVisibleListsWithTotals } from '@/lib/lists';
import { listNotifications } from '@/lib/notifications';
import { listOffers, offerPriceLabel } from '@/lib/offers';
import { Loader2 } from 'lucide-react';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardPage() {
  const { user } = useAuth();
  const lists = useAsync(() => listVisibleListsWithTotals(), []);
  const notifications = useAsync(() => listNotifications(5), []);
  const offers = useAsync(() => listOffers({ limit: 5 }), []);

  const allLists = lists.data ?? [];
  const activeLists = allLists.filter(l => l.status === 'active' || l.status === 'shopping');
  const completedLists = allLists.filter(l => l.status === 'completed');

  const stats = {
    activeLists: activeLists.length,
    completed: completedLists.length,
    // What was actually recorded as paid, across every list the caller can
    // see. There is no estimate here because nothing estimates yet.
    totalSpent: allLists.reduce((sum, l) => sum + (l.actual_total ?? 0), 0),
    offers: (offers.data ?? []).length,
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <section className="rounded-2xl bg-primary-800 text-white p-5 sm:p-7 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5">
          <div className="min-w-0">
            <p className="text-sm text-primary-200">{getGreeting()}</p>
            <h1 className="mt-1 text-3xl sm:text-4xl font-semibold truncate">
              {user?.display_name?.split(' ')[0] ?? 'Welcome'}
            </h1>
            <p className="mt-2 text-sm text-primary-100 max-w-prose">
              {lists.loading
                ? 'Loading your lists…'
                : activeLists.length > 0
                  ? `You have ${activeLists.length} active ${activeLists.length === 1 ? 'list' : 'lists'} on the go.`
                  : 'No active lists yet. Start one and add items from the catalogue.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="bg-background text-primary-800 hover:bg-primary-50 h-11">
              <Link to="/lists/new">
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                New list
              </Link>
            </Button>
            <Button
              variant="ghost"
              asChild
              className="h-11 border border-white/25 text-white hover:bg-white/10 hover:text-white"
            >
              <Link to="/catalogue">
                <ShoppingCart className="w-4 h-4 mr-2" aria-hidden="true" />
                Browse products
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <Card>
        <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border [&>div:nth-child(2n)]:border-l [&>div:nth-child(2n)]:border-border lg:[&>div:nth-child(2n)]:border-l-0">
          {[
            { label: 'Active lists', value: String(stats.activeLists), icon: ListChecks },
            { label: 'Completed', value: String(stats.completed), icon: CheckCircle2 },
            { label: 'Total spent', value: formatBHD(stats.totalSpent), icon: TrendingUp },
            { label: 'Prices seen', value: offers.loading ? '—' : String(stats.offers), icon: Package },
          ].map(({ label, value, icon: Icon }) => (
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

      {/* Active Shopping Lists */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base">Active Shopping Lists</CardTitle>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/lists">
              View All <ArrowRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {lists.error && (
            <div role="alert" className="flex items-center justify-between gap-3 text-sm text-accent">
              <span className="break-words">{lists.error}</span>
              <Button variant="outline" size="sm" onClick={lists.reload}>Try again</Button>
            </div>
          )}
          {lists.loading && allLists.length === 0 && (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading your lists
            </div>
          )}
          {activeLists.map((list) => {
            const count = list.item_count ?? 0;
            const purchased = list.purchased_count ?? 0;
            const progress = count ? Math.round((purchased / count) * 100) : 0;
            return (
              <Link key={list.id} to={`/lists/${list.id}`} className="block">
                <div className="flex items-center gap-4 p-3 rounded-lg border border-border hover:bg-muted/50 transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-medium text-sm truncate">{list.name}</h3>
                      <Badge variant={list.status === 'shopping' ? 'success' : 'secondary'}>
                        {list.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {purchased} of {count} items
                      {(list.actual_total ?? 0) > 0 && ` • ${formatBHD(list.actual_total)} spent`}
                    </p>
                    <div className="mt-2">
                      <Progress value={progress} className="h-1.5" />
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </div>
              </Link>
            );
          })}
          {!lists.loading && !lists.error && activeLists.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              <ListChecks className="w-10 h-10 mx-auto mb-2 opacity-50" />
              <p className="text-sm">No active shopping lists</p>
              <Button variant="outline" size="sm" className="mt-3" asChild>
                <Link to="/lists/new">Create your first list</Link>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Two Column: Recent Activity & Notifications */}
      <div className="grid md:grid-cols-2 gap-6">
        {/* Prices the worker has actually read */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">Recently Seen Prices</CardTitle>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/catalogue">Browse All</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {offers.error ? (
              <p className="text-sm text-accent break-words">{offers.error}</p>
            ) : offers.loading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : (offers.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No prices yet. They appear once a website is configured and a worker has run against it.
              </p>
            ) : (
              (offers.data ?? []).map((offer) => (
                <Link
                  key={offer.id}
                  to="/catalogue"
                  className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50"
                >
                  <div className="w-11 h-11 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0">
                    {offer.image_url
                      ? <img src={offer.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                      : <Package className="w-5 h-5 text-muted-foreground" aria-hidden="true" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{offer.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {offer.store}
                      {offer.freshness !== 'fresh' && ' • last known price'}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-primary-600 shrink-0">{offerPriceLabel(offer)}</p>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        {/* Notifications */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">Recent Notifications</CardTitle>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/notifications">View All</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {notifications.error && (
              <p className="text-sm text-accent break-words">{notifications.error}</p>
            )}
            {notifications.loading && <p className="text-sm text-muted-foreground">Loading…</p>}
            {!notifications.loading && !notifications.error && (notifications.data ?? []).length === 0 && (
              <p className="text-sm text-muted-foreground">Nothing to catch up on.</p>
            )}
            {(notifications.data ?? []).map((notif) => (
              <div key={notif.id} className={`flex items-start gap-3 p-2 rounded-lg ${!notif.is_read ? 'bg-primary-50/50' : ''}`}>
                <div className={`p-1.5 rounded-full ${
                  notif.type === 'item_purchased' ? 'bg-primary-100 text-primary-700' :
                  notif.type === 'list_completed' ? 'bg-primary-100 text-primary-700' :
                  'bg-muted text-muted-foreground'
                }`}>
                  {notif.type === 'item_purchased' ? <CheckCircle2 className="w-3.5 h-3.5" /> :
                   notif.type === 'list_completed' ? <ListChecks className="w-3.5 h-3.5" /> :
                   <AlertCircle className="w-3.5 h-3.5" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{notif.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{notif.message}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{formatRelativeTime(notif.created_at)}</p>
                </div>
                {!notif.is_read && <div className="w-2 h-2 rounded-full bg-primary-600 mt-2 shrink-0" />}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
