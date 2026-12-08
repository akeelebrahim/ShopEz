// ===========================================
// Choosing a product image from what a page offers
// ===========================================
//
// Storefronts rarely put the real image in `src`. Lazy loaders leave a
// placeholder there and keep the real address in `data-src`, `srcset`, a
// `<picture><source>`, an inline `background-image`, or a `<noscript>` copy.
// The page code only COLLECTS those raw strings; every decision about them is
// made here, in Node, where they are plain data.
//
// An image address is stored and later loaded by a shopper's browser, so it is
// validated as hard as a link: http(s) only, no credentials, bounded length.
// Unlike a product URL it is NOT canonicalized: CDN addresses often carry
// signed or ordered query strings, and re-encoding them breaks the image.

export interface ImageCandidate {
  kind: 'src' | 'srcset' | 'style' | 'html';
  value: string;
}

const MAX_URL_LENGTH = 2048;
const PREFERRED_MAX_WIDTH = 1600;

/** File names that are a stand-in rather than the product. */
const PLACEHOLDER_FILE =
  /^(placeholder|blank|spacer|pixel|transparent|loader|loading|lazy|noimage|no-image|no_image|1x1)[-_]?\d*\.[a-z0-9]+$/i;

export interface SrcsetEntry {
  url: string;
  /** Width in pixels, or an estimate for density descriptors. */
  width: number;
}

/** Parses a `srcset` value. URLs may contain commas, so only `, ` splits. */
export function parseSrcset(value: string): SrcsetEntry[] {
  // "a.jpg 1x,b.jpg 2x": a comma straight after a descriptor still separates.
  const spaced = value.replace(/([wx]),(?=\S)/gi, '$1, ');
  const entries: SrcsetEntry[] = [];
  for (const piece of spaced.split(/\s*,\s+/)) {
    const tokens = piece.trim().split(/\s+/);
    const url = tokens[0];
    if (!url) continue;
    const descriptor = tokens[1] ?? '';
    let width = 500;
    const w = /^(\d+(?:\.\d+)?)w$/i.exec(descriptor);
    const x = /^(\d+(?:\.\d+)?)x$/i.exec(descriptor);
    if (w) width = Number(w[1]);
    else if (x) width = Number(x[1]) * 500;
    entries.push({ url, width });
  }
  return entries;
}

/** The largest entry up to a sensible size, else the smallest available. */
export function pickFromSrcset(value: string): string | null {
  const entries = parseSrcset(value);
  if (entries.length === 0) return null;
  const withinLimit = entries.filter((e) => e.width <= PREFERRED_MAX_WIDTH);
  const pool = withinLimit.length > 0 ? withinLimit : entries;
  const best = withinLimit.length > 0
    ? pool.reduce((a, b) => (b.width >= a.width ? b : a))
    : pool.reduce((a, b) => (b.width < a.width ? b : a));
  return best.url;
}

/**
 * Validates one image address against the page it came from. Returns null for
 * anything that is not a loadable http(s) image address.
 */
export function safeImageUrl(raw: string, pageUrl: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.length > MAX_URL_LENGTH) return null;
  // An inline pixel or blob carries no address a shopper could load.
  if (/^(data|blob|javascript|about):/i.test(trimmed)) return null;

  let url: URL;
  try {
    url = new URL(trimmed, pageUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.hostname === '') return null;

  const file = url.pathname.split('/').pop() ?? '';
  if (PLACEHOLDER_FILE.test(file)) return null;

  url.hash = '';
  const href = url.toString();
  return href.length > MAX_URL_LENGTH ? null : href;
}

function urlsFromCandidate(candidate: ImageCandidate): string[] {
  switch (candidate.kind) {
    case 'src':
      return [candidate.value];
    case 'srcset': {
      const best = pickFromSrcset(candidate.value);
      return best ? [best] : [];
    }
    case 'style': {
      const match = /url\(\s*(['"]?)(.+?)\1\s*\)/i.exec(candidate.value);
      return match?.[2] ? [match[2]] : [];
    }
    case 'html': {
      // A <noscript> fallback arrives as markup text. Only addresses are read
      // from it; the markup itself is never parsed into the page.
      const out: string[] = [];
      const set = /\ssrcset\s*=\s*["']([^"']+)["']/i.exec(candidate.value);
      const setBest = set?.[1] ? pickFromSrcset(set[1]) : null;
      if (setBest) out.push(setBest);
      const src = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(candidate.value);
      if (src?.[1]) out.push(src[1]);
      return out;
    }
  }
}

/** The first candidate that is a real, loadable image address. */
export function chooseImageUrl(candidates: readonly ImageCandidate[], pageUrl: string): string | null {
  for (const candidate of candidates) {
    for (const raw of urlsFromCandidate(candidate)) {
      const safe = safeImageUrl(raw, pageUrl);
      if (safe) return safe;
    }
  }
  return null;
}
