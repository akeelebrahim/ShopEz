import { describe, expect, it } from 'vitest';
import {
  canonicalProductUrl,
  freshnessFor,
  isTrackingParam,
  sourceProductKey,
  validateProvenance,
  type ProductProvenance,
} from './identity';

/** Asserts a successful canonicalization and returns the URL. */
function canon(input: string | null | undefined): string {
  const result = canonicalProductUrl(input);
  if (!result.ok) throw new Error(`Expected ${String(input)} to canonicalize, got ${result.reason}`);
  return result.url;
}

describe('canonicalProductUrl: variant-distinguishing parameters survive', () => {
  it('keeps a query parameter that selects a variant', () => {
    // Dropping ?size would merge the 1L and 2L products into one row and let
    // one price overwrite the other.
    expect(canon('https://shop.example.bh/p/milk?size=1L')).toBe('https://shop.example.bh/p/milk?size=1L');
    expect(canon('https://shop.example.bh/p/milk?size=2L')).toBe('https://shop.example.bh/p/milk?size=2L');
    expect(canon('https://shop.example.bh/p/milk?size=1L')).not.toBe(canon('https://shop.example.bh/p/milk?size=2L'));
  });

  it('keeps unknown parameters, because an unknown parameter may be a variant', () => {
    expect(canon('https://shop.example.bh/p/x?colour=red&weirdparam=7')).toBe(
      'https://shop.example.bh/p/x?colour=red&weirdparam=7'
    );
  });

  it('orders parameters so the same product gives the same key', () => {
    expect(canon('https://shop.example.bh/p/x?b=2&a=1')).toBe(canon('https://shop.example.bh/p/x?a=1&b=2'));
  });

  it('distinguishes repeated parameters by value', () => {
    expect(canon('https://shop.example.bh/p/x?tag=a&tag=b')).toBe('https://shop.example.bh/p/x?tag=a&tag=b');
    expect(canon('https://shop.example.bh/p/x?tag=a&tag=b')).not.toBe(canon('https://shop.example.bh/p/x?tag=a'));
  });
});

describe('canonicalProductUrl: noise is removed', () => {
  it('drops tracking parameters', () => {
    expect(canon('https://shop.example.bh/p/x?utm_source=fb&utm_medium=cpc&size=1L')).toBe(
      'https://shop.example.bh/p/x?size=1L'
    );
    expect(canon('https://shop.example.bh/p/x?gclid=abc&fbclid=def')).toBe('https://shop.example.bh/p/x');
  });

  it('recognizes the tracking denylist', () => {
    for (const name of ['utm_source', 'utm_campaign', 'gclid', 'fbclid', 'msclkid', 'mc_cid', '_ga', 'srsltid']) {
      expect(isTrackingParam(name), name).toBe(true);
    }
    for (const name of ['size', 'variant', 'colour', 'sku', 'id', 'pack']) {
      expect(isTrackingParam(name), name).toBe(false);
    }
  });

  it('drops the fragment', () => {
    expect(canon('https://shop.example.bh/p/x?size=1L#reviews')).toBe('https://shop.example.bh/p/x?size=1L');
  });

  it('lowercases the host and drops a default port', () => {
    expect(canon('https://SHOP.Example.BH:443/p/x')).toBe('https://shop.example.bh/p/x');
    expect(canon('http://shop.example.bh:80/p/x')).toBe('http://shop.example.bh/p/x');
  });

  it('keeps a non-default port', () => {
    expect(canon('https://shop.example.bh:8443/p/x')).toBe('https://shop.example.bh:8443/p/x');
  });

  it('preserves path case, which can be significant', () => {
    expect(canon('https://shop.example.bh/P/Milk')).toBe('https://shop.example.bh/P/Milk');
  });
});

describe('canonicalProductUrl: what it refuses', () => {
  it('refuses a non-http scheme', () => {
    for (const input of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://example.bh/x']) {
      const r = canonicalProductUrl(input);
      expect(r.ok, input).toBe(false);
      if (!r.ok) expect(r.reason).toBe('unsupported-scheme');
    }
  });

  it('refuses credentials in the URL, which must never be stored or followed', () => {
    const r = canonicalProductUrl('https://user:pass@shop.example.bh/p/x');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('credentials-in-url');
  });

  it('refuses empty and unparseable input', () => {
    for (const [input, expected] of [
      ['', 'empty'],
      ['   ', 'empty'],
      [null, 'empty'],
      ['not a url', 'unparseable'],
      ['/relative/path', 'unparseable'],
    ] as const) {
      const r = canonicalProductUrl(input);
      expect(r.ok, String(input)).toBe(false);
      if (!r.ok) expect(r.reason).toBe(expected);
    }
  });
});

describe('sourceProductKey', () => {
  it('prefers a stable site id over the URL', () => {
    const key = sourceProductKey({
      sourceId: 'src-1',
      sourceProductId: 'SKU-99',
      canonicalUrl: 'https://shop.example.bh/p/x',
    });
    expect(key).toBe('src-1::id:SKU-99');
  });

  it('is unchanged when the URL moves but the id does not', () => {
    const a = sourceProductKey({ sourceId: 's', sourceProductId: 'SKU-9', canonicalUrl: 'https://a.bh/old' });
    const b = sourceProductKey({ sourceId: 's', sourceProductId: 'SKU-9', canonicalUrl: 'https://a.bh/new' });
    expect(a).toBe(b);
  });

  it('falls back to the canonical URL when there is no id', () => {
    expect(sourceProductKey({ sourceId: 's', sourceProductId: null, canonicalUrl: 'https://a.bh/p?size=1L' })).toBe(
      's::url:https://a.bh/p?size=1L'
    );
    expect(sourceProductKey({ sourceId: 's', sourceProductId: '  ', canonicalUrl: 'https://a.bh/p' })).toBe(
      's::url:https://a.bh/p'
    );
  });

  it('keeps variants apart when only the URL distinguishes them', () => {
    const one = sourceProductKey({ sourceId: 's', canonicalUrl: 'https://a.bh/p?size=1L' });
    const two = sourceProductKey({ sourceId: 's', canonicalUrl: 'https://a.bh/p?size=2L' });
    expect(one).not.toBe(two);
  });

  it('keeps sources apart', () => {
    const a = sourceProductKey({ sourceId: 'src-a', sourceProductId: 'SKU-1', canonicalUrl: 'https://a.bh/p' });
    const b = sourceProductKey({ sourceId: 'src-b', sourceProductId: 'SKU-1', canonicalUrl: 'https://a.bh/p' });
    expect(a).not.toBe(b);
  });
});

const completeProvenance: ProductProvenance = {
  sourceId: 'src-1',
  sourceName: 'Example Market',
  adapterType: 'playwright',
  canonicalUrl: 'https://shop.example.bh/p/milk?size=1L',
  rawPriceText: 'BHD 0.650',
  extractedAt: '2026-12-03T09:00:00.000Z',
  store: 'Example Market Seef',
  region: 'BH',
  currency: 'BHD',
  unit: 'L',
  packSize: '',
  variantKey: 'size=1L',
  freshness: 'fresh',
};

describe('validateProvenance', () => {
  it('accepts a complete record', () => {
    const r = validateProvenance(completeProvenance);
    expect(r.isValid).toBe(true);
    expect(r.missing).toEqual([]);
    expect(r.errors).toEqual([]);
  });

  it('names every missing required field', () => {
    const r = validateProvenance({});
    expect(r.isValid).toBe(false);
    expect(r.missing).toContain('sourceId');
    expect(r.missing).toContain('store');
    expect(r.missing).toContain('region');
    expect(r.missing).toContain('unit');
    expect(r.missing).toContain('extractedAt');
  });

  it('treats a blank store or region as missing, not as a value', () => {
    expect(validateProvenance({ ...completeProvenance, store: '' }).missing).toContain('store');
    expect(validateProvenance({ ...completeProvenance, region: '   ' }).missing).toContain('region');
  });

  it('requires packSize and variantKey to be present even when empty', () => {
    const { packSize: _p, variantKey: _v, ...withoutOptional } = completeProvenance;
    const r = validateProvenance(withoutOptional);
    expect(r.isValid).toBe(false);
    expect(r.missing).toContain('packSize');
    expect(r.missing).toContain('variantKey');
  });

  it('accepts an empty packSize, which means not a pack', () => {
    expect(validateProvenance({ ...completeProvenance, packSize: '' }).isValid).toBe(true);
  });

  it('refuses a non-BHD currency', () => {
    const r = validateProvenance({ ...completeProvenance, currency: 'SAR' as unknown as 'BHD' });
    expect(r.isValid).toBe(false);
    expect(r.errors.join(' ')).toContain('BHD');
  });

  it('refuses an unparseable timestamp', () => {
    const r = validateProvenance({ ...completeProvenance, extractedAt: 'last Tuesday' });
    expect(r.isValid).toBe(false);
    expect(r.errors.join(' ')).toContain('timestamp');
  });

  it('refuses a URL that is not in canonical form', () => {
    const r = validateProvenance({
      ...completeProvenance,
      canonicalUrl: 'https://shop.example.bh/p/milk?utm_source=fb&size=1L',
    });
    expect(r.isValid).toBe(false);
    expect(r.errors.join(' ')).toContain('canonical');
  });

  it('refuses an unusable URL', () => {
    const r = validateProvenance({ ...completeProvenance, canonicalUrl: 'javascript:alert(1)' });
    expect(r.isValid).toBe(false);
  });

  it('refuses an unknown freshness', () => {
    const r = validateProvenance({ ...completeProvenance, freshness: 'maybe' as never });
    expect(r.isValid).toBe(false);
  });

  it('refuses a null record', () => {
    expect(validateProvenance(null).isValid).toBe(false);
    expect(validateProvenance(undefined).isValid).toBe(false);
  });
});

describe('freshnessFor', () => {
  const now = new Date('2026-12-03T12:00:00.000Z');

  it('is fresh within the source interval', () => {
    expect(freshnessFor({ extractedAt: '2026-12-03T11:00:00.000Z', scrapeFrequencyHours: 6, now })).toBe('fresh');
  });

  it('tolerates one missed run', () => {
    // 11 hours old on a 6 hour schedule: one run was missed, still shown.
    expect(freshnessFor({ extractedAt: '2026-12-03T01:00:00.000Z', scrapeFrequencyHours: 6, now })).toBe('fresh');
  });

  it('is stale after two missed runs', () => {
    expect(freshnessFor({ extractedAt: '2026-12-02T23:00:00.000Z', scrapeFrequencyHours: 6, now })).toBe('stale');
  });

  it('treats an unparseable or future timestamp as failed', () => {
    expect(freshnessFor({ extractedAt: 'nonsense', scrapeFrequencyHours: 6, now })).toBe('failed');
    expect(freshnessFor({ extractedAt: '2026-12-04T00:00:00.000Z', scrapeFrequencyHours: 6, now })).toBe('failed');
  });

  it('never divides by a zero interval', () => {
    expect(freshnessFor({ extractedAt: '2026-12-03T11:30:00.000Z', scrapeFrequencyHours: 0, now })).toBe('fresh');
  });
});
