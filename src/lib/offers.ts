// ===========================================
// What the scraper has actually observed
// ===========================================
//
// The catalogue reads `scraped_offers`, not `products`. That is where real
// prices land: one row per (source, source_key), money in integer fils, each
// row carrying the store, the region and how old the figure is. The products
// table holds no prices and, at the time of writing, no rows.
//
// Two consequences the screens have to respect:
//
//  * A row's price is the LAST GOOD price. `freshness` says whether the most
//    recent run confirmed it ('fresh'), did not see the row ('stale'), or saw
//    it and could not read it ('failed'). A price is never shown without its
//    age, because a stale figure presented as current is worse than none.
//  * Client roles hold SELECT only. Nothing here can write an offer; only the
//    worker can, through `record_scrape_observations`.

import { supabase } from './supabase/client';
import { formatFils } from './money';
import type { AvailabilityStatus } from '@/types';

export class OfferError extends Error {}

export interface Offer {
  id: string;
  source_id: string;
  source_key: string;
  product_url: string;
  name: string;
  name_ar: string | null;
  image_url: string | null;
  unit: string | null;
  pack_size: string | null;
  store: string;
  region: string;
  availability: AvailabilityStatus;
  /** Integer fils, or null if no readable price has ever arrived. */
  price_fils: number | null;
  currency: 'BHD';
  raw_price_text: string | null;
  freshness: 'fresh' | 'stale' | 'failed';
  last_failure_reason: string | null;
  price_confirmed_at: string | null;
  last_seen_at: string;
}

const OFFER_COLUMNS =
  'id, source_id, source_key, product_url, name, name_ar, image_url, unit, pack_size, store, region, availability, price_fils, currency, raw_price_text, freshness, last_failure_reason, price_confirmed_at, last_seen_at';

export interface OfferQuery {
  /** Case-insensitive match on the offer's name, in either language. */
  search?: string;
  store?: string;
  limit?: number;
}

export async function listOffers(query: OfferQuery = {}): Promise<Offer[]> {
  let builder = supabase.from('scraped_offers').select(OFFER_COLUMNS);

  if (query.search?.trim()) {
    // PostgREST escaping: a comma or parenthesis in the term would otherwise
    // be read as more filter syntax.
    const term = query.search.trim().replace(/[,()]/g, ' ');
    builder = builder.or(`name.ilike.%${term}%,name_ar.ilike.%${term}%`);
  }
  if (query.store) builder = builder.eq('store', query.store);

  const { data, error } = await builder
    // A confirmed price first, newest confirmation first. Rows that have never
    // had a readable price sort last.
    .order('price_confirmed_at', { ascending: false, nullsFirst: false })
    .limit(query.limit ?? 200);

  if (error) throw new OfferError(`Could not load prices: ${error.message}`);
  return (data ?? []) as unknown as Offer[];
}

/** The stores that have any observed offer, for a filter row. */
export async function listOfferStores(): Promise<string[]> {
  const { data, error } = await supabase
    .from('scraped_offers')
    .select('store')
    .limit(5000);
  if (error) throw new OfferError(`Could not load the stores: ${error.message}`);
  const stores = new Set<string>();
  for (const row of (data ?? []) as unknown as { store: string }[]) stores.add(row.store);
  return [...stores].sort();
}

/** The price as text, in dinars with three decimals, or a plain "no price". */
export function offerPriceLabel(offer: Offer): string {
  return offer.price_fils === null ? 'No price read yet' : formatFils(offer.price_fils);
}

/** How a figure's age should be described next to it. */
export function freshnessLabel(offer: Offer): string {
  switch (offer.freshness) {
    case 'fresh':
      return 'Confirmed by the last run';
    case 'stale':
      return 'Last known price; the last run did not see this item';
    case 'failed':
      return offer.last_failure_reason
        ? `Last known price; the last run could not read it (${offer.last_failure_reason})`
        : 'Last known price; the last run could not read it';
  }
}

/**
 * How many offers exist, without transferring them.
 *
 * `head: true` asks PostgREST for the count alone. Client roles hold SELECT
 * on the whole table, so this is a system-wide figure rather than a per-user
 * one.
 */
export async function countOffers(): Promise<number> {
  const { count, error } = await supabase
    .from('scraped_offers')
    .select('id', { count: 'exact', head: true });
  if (error) throw new OfferError(`Could not count the prices: ${error.message}`);
  return count ?? 0;
}
