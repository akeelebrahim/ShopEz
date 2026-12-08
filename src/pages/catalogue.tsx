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
      <div className="absolute inset-0 bg-foreground/50" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add to a list"
        className="relative w-full sm:max-w-md bg-background rounded-t-2xl sm:rounded-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 animate-fade-in max-h-[80vh] overflow-y-auto shadow-xl"
      >
        <div>
          <h3 className="font-display text-lg font-semibold">Add to a list</h3>
          <p className="text-sm text-muted-foreground mt-0.5">{offer.name}</p>
        </div>

        {problem && <p className="text-sm text-accent" role="alert">{problem}</p>}
        {added && <p className="text-sm text-primary-700" role="status">Added to {added}.</p>}

        {lists.error ? (
          <p className="text-sm text-accent" role="alert">{lists.error}</p>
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
                className="w-full min-h-11 flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border border-border hover:bg-muted/60 hover:border-primary-300 text-left disabled:opacity-50 transition-colors"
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
    <Card className="group flex flex-col hover:border-primary-300 hover:shadow-md transition-all duration-200 overflow-hidden">
      <div className="aspect-square bg-muted/60 flex items-center justify-center relative">
        {offer.image_url ? (
          // Referrer withheld: the store does not need to be told which of our
          // pages a viewer is on.
          <img
            src={offer.image_url}
            alt={offer.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain p-2 mix-blend-multiply"
          />
        ) : (
          <Package className="w-10 h-10 text-muted-foreground/60" aria-hidden="true" />
        )}
        <div className="absolute top-2 left-2">
          <FreshnessBadge offer={offer} />
        </div>
      </div>
      <CardContent className="p-3 flex-1">
        <div className="flex h-full flex-col gap-1.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground truncate">{offer.store}</p>
          <h3 className="text-sm font-medium leading-snug line-clamp-2" title={offer.name}>
            {offer.name}
          </h3>
          {offer.name_ar && (
            <p className="text-xs text-muted-foreground line-clamp-1" dir="rtl">{offer.name_ar}</p>
          )}
          <div className="mt-auto pt-1">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className={cn(
                'font-display tabular-nums',
                offer.price_fils === null ? 'text-muted-foreground text-sm' : 'text-xl font-semibold text-primary-700'
              )}>
                {offerPriceLabel(offer)}
              </span>
              {offer.pack_size && <span className="text-xs text-muted-foreground">{offer.pack_size}</span>}
            </div>
            <p className="text-xs text-muted-foreground leading-snug mt-0.5">{freshnessLabel(offer)}</p>
          </div>
          <div className="flex items-center justify-between pt-2 gap-2 border-t border-border">
            <a
              href={offer.product_url}
              target="_blank"
              rel="noreferrer noopener nofollow"
              className="inline-flex size-11 -ml-2 items-center justify-center text-muted-foreground hover:text-foreground"
              aria-label={`Open ${offer.name} at ${offer.store}`}
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </a>
            <Button
              size="sm"
              variant="ghost"
              className="h-11 px-3 text-primary-700 hover:text-primary-800 hover:bg-primary-50"
              onClick={() => onAdd(offer)}
            >
              <Plus className="w-4 h-4 mr-1" aria-hidden="true" />
              Add
            </Button>
          </div>
        </div>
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
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Prices</h1>
          <p className="text-sm text-muted-foreground mt-1" aria-live="polite">
            {offers.loading
              ? 'Loading…'
              : offers.error
                ? 'Could not load prices'
                : `${rows.length} ${rows.length === 1 ? 'item' : 'items'} read from store pages`}
          </p>
        </div>
        <div className="flex gap-1 rounded-xl bg-muted p-1 self-start">
          <button
            onClick={() => setView('grid')}
            className={cn(
              'size-11 sm:size-9 inline-flex items-center justify-center rounded-lg transition-colors',
              view === 'grid' ? 'bg-background text-primary-700 shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
            aria-label="Grid view"
            aria-pressed={view === 'grid'}
          >
            <Grid3X3 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            onClick={() => setView('list')}
            className={cn(
              'size-11 sm:size-9 inline-flex items-center justify-center rounded-lg transition-colors',
              view === 'list' ? 'bg-background text-primary-700 shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
            aria-label="List view"
            aria-pressed={view === 'list'}
          >
            <ListIcon className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            placeholder="Search by name, in English or Arabic…"
            aria-label="Search prices"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-11"
          />
        </div>
        <select
          value={store ?? ''}
          onChange={(e) => setStore(e.target.value || null)}
          className="h-11 rounded-md border border-input bg-background px-3 text-base sm:text-sm"
          aria-label="Store"
        >
          <option value="">All stores</option>
          {(stores.data ?? []).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="h-11 rounded-md border border-input bg-background px-3 text-base sm:text-sm"
          aria-label="Sort by"
        >
          <option value="price-asc">Cheapest first</option>
          <option value="price-desc">Dearest first</option>
          <option value="name">By name</option>
          <option value="seen">Most recently seen</option>
        </select>
      </div>

      {offers.error ? (
        <Card>
          <CardContent className="p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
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
                  ) : <Package className="w-5 h-5 text-muted-foreground/60" aria-hidden="true" />}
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
                    'font-display tabular-nums text-base',
                    offer.price_fils === null ? 'text-muted-foreground text-sm' : 'font-semibold text-primary-700'
                  )}>
                    {offerPriceLabel(offer)}
                  </p>
                  <FreshnessBadge offer={offer} />
                </div>
                <Button size="sm" variant="ghost" className="h-11 text-primary-700 hover:bg-primary-50" onClick={() => setAdding(offer)}>
                  <Plus className="w-4 h-4 mr-1" aria-hidden="true" />
                  Add
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {adding && <AddToListPanel offer={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}
