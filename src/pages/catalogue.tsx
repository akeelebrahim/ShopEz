// ===========================================
// Prices, as actually observed
// ===========================================
//
// This screen shows `scraped_offers`: what a worker read from a real store
// page. It is not a catalogue of products, because no product catalogue
// exists yet — each row is one item at one store, identified by the key that
// keeps variants apart.
//
// Every price is shown with its age. A figure whose last run could not
// confirm it is labelled as the last known price, never as current, and a row
// that has never had a readable price says so rather than showing 0.000.
//
// Until a worker runs against a configured source this screen is empty, and
// says why. That is the honest state of the system, not a failure.

import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search, Grid3X3, List as ListIcon, ExternalLink, Loader2, AlertTriangle,
  Clock, CheckCircle2, XCircle, Plus, Package,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useAsync } from '@/lib/use-async';
import {
  listOffers, listOfferStores, offerPriceLabel, freshnessLabel, type Offer,
} from '@/lib/offers';
import { plannableLists, addItem } from '@/lib/lists';
import type { ShoppingList } from '@/types';

function FreshnessBadge({ offer }: { offer: Offer }) {
  if (offer.freshness === 'fresh') {
    return (
      <Badge variant="success" className="text-[10px] gap-1">
        <CheckCircle2 className="w-3 h-3" /> fresh
      </Badge>
    );
  }
  if (offer.freshness === 'stale') {
    return (
      <Badge variant="skipped" className="text-[10px] gap-1">
        <Clock className="w-3 h-3" /> last known
      </Badge>
    );
  }
  return (
    <Badge variant="unavailable" className="text-[10px] gap-1">
      <XCircle className="w-3 h-3" /> unreadable
    </Badge>
  );
}

/** Picks which of the caller's lists an offer goes onto. */
function AddToListPanel({ offer, onClose }: { offer: Offer; onClose: () => void }) {
  const lists = useAsync(() => plannableLists(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const add = async (list: ShoppingList) => {
    setBusy(list.id);
    setProblem(null);
    try {
      await addItem({
        listId: list.id,
        customName: offer.name,
        quantity: 1,
        unit: offer.unit?.trim() || 'pcs',
        // Where the figure came from, so the shopper can tell whether the
        // number is still worth anything by the time they are in the shop.
        notes: `${offer.store}: ${offerPriceLabel(offer)}${
          offer.price_confirmed_at ? `, seen ${formatRelativeTime(offer.price_confirmed_at)}` : ''
        }`,
      });
      setAdded(list.name);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-6 space-y-4 animate-fade-in max-h-[80vh] overflow-y-auto">
        <div>
          <h3 className="font-semibold">Add to a list</h3>
          <p className="text-sm text-muted-foreground mt-0.5">{offer.name}</p>
        </div>

        {problem && <p className="text-sm text-red-600">{problem}</p>}
        {added && <p className="text-sm text-green-700">Added to {added}.</p>}

        {lists.error ? (
          <p className="text-sm text-red-600">{lists.error}</p>
        ) : lists.loading ? (
          <p className="text-sm text-muted-foreground">Loading your lists…</p>
        ) : (lists.data ?? []).length === 0 ? (
          <div className="text-sm text-muted-foreground">
            You have no list you can add to.{' '}
            <Link to="/lists/new" className="text-primary-600 underline">Create one</Link>.
          </div>
        ) : (
          <div className="space-y-2">
            {(lists.data ?? []).map(list => (
              <button
                key={list.id}
                onClick={() => add(list)}
                disabled={busy === list.id}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-lg border border-border hover:bg-muted/50 text-left disabled:opacity-50"
              >
                <span className="text-sm font-medium truncate">{list.name}</span>
                {busy === list.id
                  ? <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  : <Plus className="w-4 h-4 text-muted-foreground shrink-0" />}
              </button>
            ))}
          </div>
        )}

        <Button variant="outline" className="w-full" onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

function OfferCard({ offer, onAdd }: { offer: Offer; onAdd: (o: Offer) => void }) {
  return (
    <Card className="group overflow-hidden rounded-2xl border-border/80 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg">
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-gradient-to-br from-muted/40 to-primary-50/70 p-4">
        {offer.image_url ? (
          <img
            src={offer.image_url}
            alt={offer.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <Package className="h-12 w-12 text-primary-200" aria-hidden="true" />
        )}
        <div className="absolute left-3 top-3">
          <FreshnessBadge offer={offer} />
        </div>
        <a
          href={offer.product_url}
          target="_blank"
          rel="noreferrer noopener nofollow"
          className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full border border-white/70 bg-white/90 text-muted-foreground shadow-sm transition-colors hover:text-primary-700"
          aria-label={`Open ${offer.name} at ${offer.store}`}
        >
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>
      <CardContent className="p-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="line-clamp-2 min-h-10 text-sm font-semibold leading-5 text-foreground" title={offer.name}>
              {offer.name}
            </h3>
            {offer.name_ar && (
              <p className="mt-1 line-clamp-1 text-xs text-muted-foreground" dir="rtl">{offer.name_ar}</p>
            )}
          </div>
          <Badge variant="secondary" className="max-w-24 shrink-0 truncate rounded-full">{offer.store}</Badge>
        </div>
        <div className="flex min-h-12 items-end justify-between gap-2 border-t border-border/70 pt-3">
          <div className="min-w-0">
            <p className={cn(
              'text-xl font-bold tracking-tight',
              offer.price_fils === null ? 'text-sm font-medium text-muted-foreground' : 'text-primary-700'
            )}>
              {offerPriceLabel(offer)}
            </p>
            {offer.pack_size && <p className="mt-0.5 truncate text-xs text-muted-foreground">{offer.pack_size}</p>}
          </div>
          <Button
            size="sm"
            className="min-h-10 shrink-0 rounded-xl px-3"
            onClick={() => onAdd(offer)}
            aria-label={`Add ${offer.name} to a shopping list`}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Add
          </Button>
        </div>
        <p className="mt-3 border-t border-border/70 pt-2.5 text-xs leading-5 text-muted-foreground">{freshnessLabel(offer)}</p>
      </CardContent>
    </Card>
  );
}

export function CataloguePage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [store, setStore] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'price-asc' | 'price-desc' | 'name' | 'seen'>('price-asc');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [adding, setAdding] = useState<Offer | null>(null);

  // The search term goes to the database rather than filtering a page of
  // results, so a match further down the table is still found.
  const offers = useAsync(
    () => listOffers({ search: searchQuery, store: store ?? undefined }),
    [searchQuery, store]
  );
  const stores = useAsync(() => listOfferStores(), []);

  const rows = useMemo(() => {
    const result = [...(offers.data ?? [])];
    switch (sortBy) {
      case 'price-asc':
        // A row with no price has no place in a price ordering; it goes last
        // either way rather than counting as free.
        result.sort((a, b) => (a.price_fils ?? Infinity) - (b.price_fils ?? Infinity));
        break;
      case 'price-desc':
        result.sort((a, b) => (b.price_fils ?? -1) - (a.price_fils ?? -1));
        break;
      case 'name':
        result.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'seen':
        result.sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime());
        break;
    }
    return result;
  }, [offers.data, sortBy]);

  return (
    <div className="space-y-6 animate-fade-in">
      <section className="relative overflow-hidden rounded-3xl border border-primary-100 bg-gradient-to-br from-primary-50 via-white to-emerald-50 px-5 py-6 sm:px-8 sm:py-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-primary-700">Shop smarter</p>
            <h1 className="text-balance text-3xl font-bold tracking-tight text-foreground sm:text-4xl">Price catalogue</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
              Compare the prices we&apos;ve seen across your stores, then add an item to your next list.
            </p>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/80 px-4 py-3 shadow-sm sm:min-w-48">
            <div>
              <p className="text-2xl font-bold tracking-tight text-foreground">{offers.loading ? '—' : rows.length}</p>
              <p className="text-xs text-muted-foreground">{rows.length === 1 ? 'observed item' : 'observed items'}</p>
            </div>
            <Package className="h-5 w-5 text-primary-600" aria-hidden="true" />
          </div>
        </div>
      </section>

      <section aria-label="Catalogue filters" className="rounded-2xl border border-border bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              placeholder="Search products in English or Arabic"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 rounded-xl pl-10 text-base"
              aria-label="Search products in English or Arabic"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <select
              value={store ?? ''}
              onChange={(e) => setStore(e.target.value || null)}
              className="h-11 min-w-0 rounded-xl border border-input bg-white px-3 text-sm sm:min-w-36"
              aria-label="Filter by store"
            >
              <option value="">All stores</option>
              {(stores.data ?? []).map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="h-11 min-w-0 rounded-xl border border-input bg-white px-3 text-sm sm:min-w-44"
              aria-label="Sort products"
            >
              <option value="price-asc">Price: low to high</option>
              <option value="price-desc">Price: high to low</option>
              <option value="name">Name: A to Z</option>
              <option value="seen">Recently seen</option>
            </select>
            <div className="col-span-2 flex rounded-xl bg-muted p-1 sm:col-span-1">
              <button
                type="button"
                onClick={() => setView('grid')}
                className={cn('flex h-9 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors sm:flex-none', view === 'grid' ? 'bg-white text-primary-700 shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                aria-label="Grid view"
                aria-pressed={view === 'grid'}
              >
                <Grid3X3 className="h-4 w-4" /> <span className="sm:hidden">Grid</span>
              </button>
              <button
                type="button"
                onClick={() => setView('list')}
                className={cn('flex h-9 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors sm:flex-none', view === 'list' ? 'bg-white text-primary-700 shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                aria-label="List view"
                aria-pressed={view === 'list'}
              >
                <ListIcon className="h-4 w-4" /> <span className="sm:hidden">List</span>
              </button>
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
          <span>
            {offers.loading ? 'Loading observed prices…' : offers.error ? 'Could not load prices' : `${rows.length} ${rows.length === 1 ? 'result' : 'results'} from real store pages`}
          </span>
          {(searchQuery || store) && (
            <button type="button" className="min-h-10 rounded-lg px-3 font-medium text-primary-700 hover:bg-primary-50" onClick={() => { setSearchQuery(''); setStore(null); }}>
              Clear filters
            </button>
          )}
        </div>
      </section>

      {offers.error ? (
        <Card>
          <CardContent className="p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-medium">That did not load</p>
              <p className="text-xs text-muted-foreground mt-0.5 break-words">{offers.error}</p>
            </div>
            <Button variant="outline" size="sm" onClick={offers.reload}>Try again</Button>
          </CardContent>
        </Card>
      ) : offers.loading && rows.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading prices
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center px-6">
            <Search className="w-10 h-10 text-muted-foreground/50 mb-3" />
            <h3 className="text-lg font-semibold mb-1">
              {searchQuery || store ? 'Nothing matches that' : 'No prices yet'}
            </h3>
            <p className="text-sm text-muted-foreground max-w-md">
              {searchQuery || store
                ? 'Try a different search, or clear the store filter.'
                : 'Prices appear here once a website is configured and a worker has actually run against it. Nothing is scraped until then.'}
            </p>
          </CardContent>
        </Card>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {rows.map(offer => <OfferCard key={offer.id} offer={offer} onAdd={setAdding} />)}
        </div>
      ) : (
        <div className="space-y-2">
          {rows.map(offer => (
            <Card key={offer.id}>
              <CardContent className="p-3 flex items-center gap-3">
                <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0 overflow-hidden">
                  {offer.image_url ? (
                    <img src={offer.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                  ) : <span className="text-xl">📦</span>}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{offer.name}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {offer.store}
                    {offer.pack_size ? ` • ${offer.pack_size}` : ''} • {freshnessLabel(offer)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={cn(
                    'text-sm font-semibold',
                    offer.price_fils === null ? 'text-muted-foreground font-normal' : 'text-primary-600'
                  )}>
                    {offerPriceLabel(offer)}
                  </p>
                  <FreshnessBadge offer={offer} />
                </div>
                <Button size="sm" variant="ghost" onClick={() => setAdding(offer)}>+ Add</Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {adding && <AddToListPanel offer={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}
