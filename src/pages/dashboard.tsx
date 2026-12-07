// The dashboard reads the same data as the screens it links to: visible
// lists with their real item counts, the caller's own notifications, and the
// prices a worker has actually observed. Nothing here is a sample, and a tile
// that has nothing to show says so rather than showing a zero that looks like
// a measurement.

import React from 'react';
import { Link } from 'react-router-dom';
import {
  ListChecks, ShoppingCart, TrendingUp, Package, Plus,
  ArrowRight, CheckCircle2, AlertCircle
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
    <div className="space-y-7 animate-fade-in">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-800 via-primary-700 to-primary-600 px-6 py-7 text-white shadow-lg sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border-[36px] border-white/10" />
        <div className="pointer-events-none absolute bottom-[-5rem] right-36 h-48 w-48 rounded-full bg-white/5" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <p className="mb-3 text-sm font-semibold tracking-wide text-primary-100">YOUR SHOPPING SPACE</p>
            <h1 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">
              {getGreeting()}, {user?.display_name?.split(' ')[0] || 'there'}
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-primary-50 sm:text-base">
              Keep your lists moving and make your next shop a little easier.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button className="min-h-11 bg-white text-primary-800 hover:bg-primary-50" asChild>
              <Link to="/lists/new">
                <Plus className="mr-2 h-4 w-4" />
                Create a list
              </Link>
            </Button>
            <Button variant="outline" className="min-h-11 border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white" asChild>
              <Link to="/catalogue">
                <ShoppingCart className="mr-2 h-4 w-4" />
                Explore prices
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <section aria-label="Shopping overview" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Card className="border-primary-100 bg-gradient-to-br from-white to-primary-50/70 shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <div className="mb-5 flex items-center justify-between">
              <span className="rounded-xl bg-primary-100 p-2.5 text-primary-700"><ListChecks className="h-5 w-5" /></span>
              <span className="text-xs font-medium text-muted-foreground">IN PROGRESS</span>
            </div>
            <p className="text-3xl font-bold tracking-tight">{stats.activeLists}</p>
            <p className="mt-1 text-sm text-muted-foreground">Active lists</p>
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <div className="mb-5 flex items-center justify-between">
              <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700"><CheckCircle2 className="h-5 w-5" /></span>
              <span className="text-xs font-medium text-muted-foreground">ALL TIME</span>
            </div>
            <p className="text-3xl font-bold tracking-tight">{stats.completed}</p>
            <p className="mt-1 text-sm text-muted-foreground">Lists completed</p>
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <div className="mb-5 flex items-center justify-between">
              <span className="rounded-xl bg-sky-50 p-2.5 text-sky-700"><TrendingUp className="h-5 w-5" /></span>
              <span className="text-xs font-medium text-muted-foreground">RECORDED</span>
            </div>
            <p className="text-2xl font-bold tracking-tight sm:text-3xl">{formatBHD(stats.totalSpent)}</p>
            <p className="mt-1 text-sm text-muted-foreground">Total spent</p>
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <div className="mb-5 flex items-center justify-between">
              <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700"><Package className="h-5 w-5" /></span>
              <span className="text-xs font-medium text-muted-foreground">OBSERVED</span>
            </div>
            <p className="text-3xl font-bold tracking-tight">{offers.loading ? '—' : stats.offers}</p>
            <p className="mt-1 text-sm text-muted-foreground">Prices available</p>
          </CardContent>
        </Card>
      </section>

      {/* Active Shopping Lists */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3">
          <div>
            <CardTitle className="text-lg">Your active lists</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">Pick up where you left off.</p>
          </div>
          <Button variant="ghost" size="sm" className="shrink-0" asChild>
            <Link to="/lists">
              View All <ArrowRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {lists.error && (
            <div className="flex items-center justify-between gap-3 text-sm text-red-600">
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
                <div className="flex items-center gap-4 rounded-xl border border-border/80 bg-white p-4 transition-all hover:border-primary-200 hover:bg-primary-50/30 hover:shadow-sm">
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
        <Card className="rounded-2xl shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3">
            <div>
              <CardTitle className="text-lg">Recently seen prices</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">The latest prices read from stores.</p>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/catalogue">Browse All</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {offers.error ? (
              <p className="text-sm text-red-600 break-words">{offers.error}</p>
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
                  <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center text-lg overflow-hidden shrink-0">
                    {offer.image_url
                      ? <img src={offer.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                      : '📦'}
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
        <Card className="rounded-2xl shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3">
            <div>
              <CardTitle className="text-lg">Recent notifications</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">Updates from your shopping activity.</p>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/notifications">View All</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {notifications.error && (
              <p className="text-sm text-red-600 break-words">{notifications.error}</p>
            )}
            {notifications.loading && <p className="text-sm text-muted-foreground">Loading…</p>}
            {!notifications.loading && !notifications.error && (notifications.data ?? []).length === 0 && (
              <p className="text-sm text-muted-foreground">Nothing to catch up on.</p>
            )}
            {(notifications.data ?? []).map((notif) => (
              <div key={notif.id} className={`flex items-start gap-3 p-2 rounded-lg ${!notif.is_read ? 'bg-primary-50/50' : ''}`}>
                <div className={`p-1.5 rounded-full ${
                  notif.type === 'item_purchased' ? 'bg-green-100 text-green-600' :
                  notif.type === 'list_completed' ? 'bg-blue-100 text-blue-600' :
                  'bg-slate-100 text-slate-600'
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
