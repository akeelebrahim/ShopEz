// ===========================================
// Products from structured data the page already carries
// ===========================================
//
// Many storefronts render their grid from JSON: schema.org JSON-LD for search
// engines, `__NEXT_DATA__` or another state blob for hydration, or a JSON API
// the page calls after load. When CSS selectors find nothing (or the markup is
// too tangled to select), the same products are usually sitting in that JSON.
//
// Everything here is pure and treats its input as untrusted text. It produces
// the same RawRow the DOM reader produces, so every row still goes through the
// identical validation: strict BHD price parsing, link and identity checks,
// image checks. Nothing is invented:
//
//  * A price is accepted only with an explicit BHD currency beside it, or when
//    the price text names its own currency. A bare number is skipped, because
//    JSON often carries minor units (cents) and reading 6500 as 6,500 dinars
//    would be a silent 1000x error. An administrator who knows a source's JSON
//    is in dinars opts in with `structuredAssumeBhd`.
//  * A price range stays a range and is rejected downstream, as in HTML.
//  * A row with no link keeps no link, and is rejected downstream.

import type { ImageCandidate } from './images.ts';

/** One product container's raw strings, exactly as the page had them. */
export interface RawRow {
  name: string | null;
  nameAr: string | null;
  price: string | null;
  link: string | null;
  imageCandidates: ImageCandidate[];
  unit: string | null;
  packSize: string | null;
  availability: string | null;
  sourceProductId: string | null;
}

export interface StructuredOptions {
  /** Treat a currency-less numeric price as dinars. Off unless configured. */
  assumeBhd: boolean;
}

const MAX_NODES = 100_000;
const MAX_DEPTH = 14;
const MAX_ROWS = 2_000;
const MAX_TEXT = 500;

const NAME_KEYS = ['name', 'title', 'productName', 'product_name', 'displayName', 'display_name'];
const NAME_AR_KEYS = ['nameAr', 'name_ar', 'arabicName', 'arabic_name', 'titleAr', 'title_ar', 'name_arabic'];
const PRICE_KEYS = [
  'price',
  'salePrice',
  'sale_price',
  'finalPrice',
  'final_price',
  'currentPrice',
  'current_price',
  'specialPrice',
  'special_price',
  'sellingPrice',
  'selling_price',
];
const CURRENCY_KEYS = ['priceCurrency', 'currency', 'currencyCode', 'currency_code'];
const LINK_KEYS = ['url', 'link', 'href', 'productUrl', 'product_url', 'permalink', 'canonicalUrl', 'canonical_url'];
const ID_KEYS = ['sku', 'productID', 'productId', 'product_id', 'id'];
const IMAGE_KEYS = [
  'image',
  'imageUrl',
  'image_url',
  'thumbnail',
  'thumbnailUrl',
  'thumbnail_url',
  'featuredImage',
  'featured_image',
  'images',
  'photo',
];

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown): string | null {
  if (typeof v === 'string') {
    const t = v.replace(/\s+/g, ' ').trim();
    return t === '' ? null : t.slice(0, MAX_TEXT);
  }
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

function firstText(obj: Json, keys: readonly string[]): string | null {
  for (const key of keys) {
    const t = text(obj[key]);
    if (t) return t;
  }
  return null;
}

interface PriceRead {
  amount: string;
  currency: string | null;
  isRange: boolean;
}

function currencyOf(obj: Json): string | null {
  for (const key of CURRENCY_KEYS) {
    const t = text(obj[key]);
    if (t) return t.toUpperCase();
  }
  return null;
}

/** Reads a price out of one object, descending into price and offers objects. */
function readPrice(obj: Json, inheritedCurrency: string | null, depth = 0): PriceRead | null {
  if (depth > 3) return null;
  const currency = currencyOf(obj) ?? inheritedCurrency;

  for (const key of PRICE_KEYS) {
    const v = obj[key];
    if (typeof v === 'number' || typeof v === 'string') {
      const amount = text(v);
      if (amount) return { amount, currency, isRange: false };
    }
    if (isObject(v)) {
      const inner = text(v.amount ?? v.value ?? v.price);
      if (inner) return { amount: inner, currency: currencyOf(v) ?? currency, isRange: false };
    }
  }

  const low = text(obj.lowPrice);
  const high = text(obj.highPrice);
  if (low && high && low !== high) return { amount: `${low} - ${high}`, currency, isRange: true };
  if (low) return { amount: low, currency, isRange: false };

  const offers = obj.offers;
  if (isObject(offers)) return readPrice(offers, currency, depth + 1);
  if (Array.isArray(offers)) {
    const reads = offers
      .filter(isObject)
      .map((o) => readPrice(o, currency, depth + 1))
      .filter((r): r is PriceRead => r !== null);
    if (reads.length === 0) return null;
    const distinct = new Set(reads.map((r) => `${r.currency ?? ''}|${r.amount}`));
    if (distinct.size > 1) {
      return { amount: reads.map((r) => r.amount).join(' - '), currency: reads[0]?.currency ?? currency, isRange: true };
    }
    return reads[0] ?? null;
  }
  return null;
}

function priceText(read: PriceRead, assumeBhd: boolean): string | null {
  if (read.isRange) return read.currency ? `${read.currency} ${read.amount}` : read.amount;
  if (read.currency) return `${read.currency} ${read.amount}`;
  // The text names its own currency or unit: let the strict parser decide.
  if (/[^\d.,\s\-+]/.test(read.amount)) return read.amount;
  return assumeBhd ? read.amount : null;
}

function imageCandidates(obj: Json): ImageCandidate[] {
  const out: ImageCandidate[] = [];
  const push = (v: unknown, depth = 0): void => {
    if (out.length >= 8 || depth > 2) return;
    if (typeof v === 'string') {
      if (v.trim() !== '') out.push({ kind: 'src', value: v.trim().slice(0, 2048) });
    } else if (Array.isArray(v)) {
      for (const item of v.slice(0, 4)) push(item, depth + 1);
    } else if (isObject(v)) {
      push(v.url ?? v.src ?? v.contentUrl ?? v.large ?? v.original, depth + 1);
    }
  };
  for (const key of IMAGE_KEYS) push(obj[key]);
  const offers = obj.offers;
  if (isObject(offers)) push(offers.image);
  return out;
}

function availabilityOf(obj: Json): string | null {
  const offers = isObject(obj.offers) ? obj.offers : Array.isArray(obj.offers) && isObject(obj.offers[0]) ? obj.offers[0] : null;
  const declared = text(obj.availability) ?? (offers ? text(offers.availability) : null);
  if (declared) {
    if (/out\s*of\s*stock|sold\s*out|discontinued/i.test(declared)) return 'out of stock';
    if (/in\s*stock|instock/i.test(declared)) return 'in stock';
  }
  for (const key of ['inStock', 'in_stock', 'available', 'isAvailable', 'is_available']) {
    const v = obj[key];
    if (v === true) return 'in stock';
    if (v === false) return 'out of stock';
  }
  return null;
}

function linkOf(obj: Json): string | null {
  const own = firstText(obj, LINK_KEYS);
  if (own) return own;
  const offers = obj.offers;
  if (isObject(offers)) return text(offers.url);
  if (Array.isArray(offers) && isObject(offers[0])) return text(offers[0].url);
  return null;
}

/** Reads one object as a product, or returns null when it is not one. */
function asRow(obj: Json, options: StructuredOptions): RawRow | null {
  const name = firstText(obj, NAME_KEYS);
  if (!name) return null;
  const read = readPrice(obj, null);
  if (!read) return null;
  const price = priceText(read, options.assumeBhd);
  if (!price) return null;

  return {
    name,
    nameAr: firstText(obj, NAME_AR_KEYS),
    price,
    link: linkOf(obj),
    imageCandidates: imageCandidates(obj),
    unit: null,
    packSize: null,
    availability: availabilityOf(obj),
    sourceProductId: firstText(obj, ID_KEYS),
  };
}

/** Finds every product-shaped object in a parsed JSON value. */
export function rowsFromJsonValue(value: unknown, options: StructuredOptions): RawRow[] {
  const rows: RawRow[] = [];
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 0 }];
  let visited = 0;

  while (stack.length > 0 && visited < MAX_NODES && rows.length < MAX_ROWS) {
    const { node, depth } = stack.pop()!;
    visited += 1;
    if (depth > MAX_DEPTH) continue;

    if (Array.isArray(node)) {
      // Reverse so the first item is read first and rows keep page order.
      for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], depth: depth + 1 });
      continue;
    }
    if (!isObject(node)) continue;

    const row = asRow(node, options);
    if (row) {
      rows.push(row);
      // A product's own variants and offers are part of it, not more products.
      continue;
    }
    const children = Object.values(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i], depth: depth + 1 });
  }
  return rows;
}

/** Parses JSON texts and reads products from each. Bad JSON is skipped. */
export function rowsFromJsonTexts(texts: readonly string[], options: StructuredOptions): RawRow[] {
  const rows: RawRow[] = [];
  for (const raw of texts) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    rows.push(...rowsFromJsonValue(parsed, options));
    if (rows.length >= MAX_ROWS) break;
  }
  return rows;
}
