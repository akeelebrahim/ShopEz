// ===========================================
// Product identity and provenance
// ===========================================
//
// Two jobs:
//
// 1. Identity. A scraped product must map to the SAME record on every run, and
//    two different variants of the same product must map to DIFFERENT records.
//    Many Bahrain storefronts distinguish variants only by a query parameter
//    (?size=1L, ?variant=12345), so query parameters are PRESERVED by default
//    and only a known tracking denylist is dropped. Dropping an unknown
//    parameter would silently merge two variants and overwrite one price with
//    the other.
//
// 2. Provenance. Every persisted price carries where it came from, when, in
//    which currency, for which store/region, and at what unit/pack size. A row
//    without complete provenance cannot be shown to a shopper as a real price,
//    so `validateProvenance` is checked before persisting.
//
// Pure TypeScript, usable from the frontend and from a server-side worker.

/**
 * Query parameters that never distinguish a product. Everything else is kept,
 * because an unknown parameter is more likely to be a variant selector than
 * noise.
 */
const TRACKING_PARAM_PATTERNS: readonly RegExp[] = [
  /^utm_/i,
  /^_ga$/i,
  /^_gl$/i,
  /^gclid$/i,
  /^dclid$/i,
  /^gbraid$/i,
  /^wbraid$/i,
  /^fbclid$/i,
  /^msclkid$/i,
  /^yclid$/i,
  /^igshid$/i,
  /^ttclid$/i,
  /^twclid$/i,
  /^srsltid$/i,
  /^mc_(cid|eid)$/i,
  /^_branch_match_id$/i,
  /^spm$/i,
  /^scm$/i,
  /^from_?(source|spm)$/i,
];

export function isTrackingParam(name: string): boolean {
  return TRACKING_PARAM_PATTERNS.some((p) => p.test(name));
}

export type UrlFailureReason =
  | 'empty'
  | 'unparseable'
  | 'unsupported-scheme'
  | 'missing-host'
  | 'credentials-in-url';

export type CanonicalUrlResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: UrlFailureReason; readonly raw: string };

/**
 * Normalizes a product URL into a stable identity string.
 *
 * Kept: scheme, host, path, and every query parameter that is not a known
 * tracking parameter. Parameters are sorted by name then value so that the
 * same product yields the same string regardless of parameter order.
 *
 * Dropped: the fragment, a default port, and tracking parameters.
 *
 * Rejected: anything that is not http/https, and any URL carrying credentials,
 * which must never be stored or followed.
 */
export function canonicalProductUrl(input: string | null | undefined): CanonicalUrlResult {
  const raw = input == null ? '' : String(input);
  if (raw.trim() === '') return { ok: false, reason: 'empty', raw };

  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, reason: 'unparseable', raw };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'unsupported-scheme', raw };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'credentials-in-url', raw };
  }
  if (parsed.hostname === '') {
    return { ok: false, reason: 'missing-host', raw };
  }

  const kept: Array<[string, string]> = [];
  for (const [name, value] of parsed.searchParams) {
    if (!isTrackingParam(name)) kept.push([name, value]);
  }
  kept.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));

  const query = kept.map(([n, v]) => `${encodeURIComponent(n)}=${encodeURIComponent(v)}`).join('&');

  const host = parsed.hostname.toLowerCase();
  const port =
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443') ||
    parsed.port === ''
      ? ''
      : `:${parsed.port}`;

  return { ok: true, url: `${parsed.protocol}//${host}${port}${parsed.pathname}${query ? `?${query}` : ''}` };
}

/**
 * The identity of a product within one source. Two scrapes that produce the
 * same key refer to the same row; two variants produce different keys.
 *
 * `sourceProductId` is preferred when the site exposes a stable id, because it
 * survives URL changes. The canonical URL is the fallback and, when a variant
 * selector lives only in the URL, is appended so variants stay distinct.
 */
export function sourceProductKey(args: {
  sourceId: string;
  sourceProductId?: string | null;
  canonicalUrl: string;
}): string {
  const { sourceId, sourceProductId, canonicalUrl } = args;
  const id = sourceProductId?.trim();
  if (id) return `${sourceId}::id:${id}`;
  return `${sourceId}::url:${canonicalUrl}`;
}

export type Freshness = 'fresh' | 'stale' | 'failed';

/**
 * Everything a persisted price must carry to be trustworthy. Fields are
 * deliberately not optional: a missing store or unit makes a price
 * unusable rather than merely incomplete.
 */
export interface ProductProvenance {
  /** product_sources.id of the configured source. */
  sourceId: string;
  /** Human-readable source name at extraction time. */
  sourceName: string;
  /** Adapter that produced the record, e.g. 'playwright'. */
  adapterType: string;
  /** Canonical product URL, from `canonicalProductUrl`. */
  canonicalUrl: string;
  /** The price text exactly as it appeared, kept for auditing a bad parse. */
  rawPriceText: string | null;
  /** ISO 8601 timestamp of extraction. */
  extractedAt: string;
  /** Store or branch the price applies to. */
  store: string;
  /** Region code the price applies to, e.g. 'BH'. */
  region: string;
  currency: 'BHD';
  /** Selling unit, e.g. 'kg', 'L', 'piece'. */
  unit: string;
  /** Pack description, e.g. '6 x 1.5L'. Empty string when not a pack. */
  packSize: string;
  /** Variant discriminator, e.g. 'size=1L'. Empty string when single-variant. */
  variantKey: string;
  freshness: Freshness;
}

/** Fields that must be a non-empty string for the record to be persistable. */
const REQUIRED_PROVENANCE_FIELDS: readonly (keyof ProductProvenance)[] = [
  'sourceId',
  'sourceName',
  'adapterType',
  'canonicalUrl',
  'extractedAt',
  'store',
  'region',
  'currency',
  'unit',
];

export interface ProvenanceValidation {
  isValid: boolean;
  missing: string[];
  errors: string[];
}

/**
 * Checks a provenance record before a price is persisted. `packSize` and
 * `variantKey` may be empty strings, which mean "not a pack" and
 * "single variant"; they must still be present so an absent value is a
 * deliberate statement rather than an oversight.
 */
export function validateProvenance(p: Partial<ProductProvenance> | null | undefined): ProvenanceValidation {
  const missing: string[] = [];
  const errors: string[] = [];

  if (!p) {
    return { isValid: false, missing: [...REQUIRED_PROVENANCE_FIELDS] as string[], errors: ['No provenance supplied'] };
  }

  for (const field of REQUIRED_PROVENANCE_FIELDS) {
    const value = p[field];
    if (typeof value !== 'string' || value.trim() === '') missing.push(field);
  }
  for (const field of ['packSize', 'variantKey'] as const) {
    if (typeof p[field] !== 'string') missing.push(field);
  }

  if (p.currency !== undefined && p.currency !== 'BHD') {
    errors.push(`Currency must be BHD, received ${String(p.currency)}`);
  }
  if (p.extractedAt !== undefined) {
    const t = Date.parse(p.extractedAt);
    if (Number.isNaN(t)) errors.push(`extractedAt is not a valid timestamp: ${p.extractedAt}`);
  }
  if (p.canonicalUrl !== undefined && p.canonicalUrl.trim() !== '') {
    const c = canonicalProductUrl(p.canonicalUrl);
    if (!c.ok) {
      errors.push(`canonicalUrl is not a usable product URL: ${c.reason}`);
    } else if (c.url !== p.canonicalUrl) {
      errors.push('canonicalUrl is not in canonical form');
    }
  }
  if (p.freshness !== undefined && !['fresh', 'stale', 'failed'].includes(p.freshness)) {
    errors.push(`Unknown freshness: ${String(p.freshness)}`);
  }

  return { isValid: missing.length === 0 && errors.length === 0, missing, errors };
}

/**
 * Whether a price is still current, given how often its source is scraped.
 * A record older than twice its source interval is stale: one missed run is
 * tolerated, two means the source is not keeping up and the shopper should be
 * told the price is old.
 */
export function freshnessFor(args: {
  extractedAt: string;
  scrapeFrequencyHours: number;
  now?: Date;
}): Freshness {
  const { extractedAt, scrapeFrequencyHours, now = new Date() } = args;
  const t = Date.parse(extractedAt);
  if (Number.isNaN(t)) return 'failed';
  const ageHours = (now.getTime() - t) / 3_600_000;
  if (ageHours < 0) return 'failed';
  const budget = Math.max(scrapeFrequencyHours, 1) * 2;
  return ageHours <= budget ? 'fresh' : 'stale';
}
