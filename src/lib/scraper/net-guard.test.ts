import { describe, expect, it } from 'vitest';
import {
  blockedAddressReason,
  blockedIpv4Reason,
  blockedIpv6Reason,
  checkRedirectHop,
  checkResolvedAddresses,
  checkScrapeTarget,
  checkUrlShape,
  parseIpv4,
  parseIpv6,
  type BlockReason,
  type DnsLookup,
} from './net-guard';

/** A resolver that always returns the given addresses. */
function resolvesTo(...addresses: string[]): DnsLookup {
  return async () => addresses;
}

const resolvesPublic = resolvesTo('93.184.216.34');

/** Asserts the shape check refused, and returns the reason. */
function shapeReason(url: string | null | undefined): BlockReason {
  const r = checkUrlShape(url);
  if (r.ok) throw new Error(`Expected ${String(url)} to be refused, it was allowed`);
  return r.reason;
}

describe('parseIpv4', () => {
  it('parses a dotted quad', () => {
    expect(parseIpv4('127.0.0.1')).toEqual([127, 0, 0, 1]);
    expect(parseIpv4('0.0.0.0')).toEqual([0, 0, 0, 0]);
    expect(parseIpv4('255.255.255.255')).toEqual([255, 255, 255, 255]);
  });

  it('refuses leading zeros, which some resolvers read as octal', () => {
    // "0177.0.0.1" is 127.0.0.1 to an octal reader and something else to a
    // decimal reader. That disagreement is a bypass, so it is not parsed.
    expect(parseIpv4('0177.0.0.1')).toBeNull();
    expect(parseIpv4('127.0.0.01')).toBeNull();
  });

  it('refuses out-of-range and malformed input', () => {
    expect(parseIpv4('256.0.0.1')).toBeNull();
    expect(parseIpv4('1.2.3')).toBeNull();
    expect(parseIpv4('1.2.3.4.5')).toBeNull();
    expect(parseIpv4('1.2.3.-4')).toBeNull();
    expect(parseIpv4('example.com')).toBeNull();
  });
});

describe('parseIpv6', () => {
  it('parses a full address', () => {
    expect(parseIpv6('2001:0db8:0000:0000:0000:0000:0000:0001')).toEqual([0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]);
  });

  it('expands compressed zeros', () => {
    expect(parseIpv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6('::')).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseIpv6('fe80::1')).toEqual([0xfe80, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6('2001:db8::8:800:200c:417a')).toEqual([0x2001, 0xdb8, 0, 0, 8, 0x800, 0x200c, 0x417a]);
  });

  it('unwraps an embedded IPv4 tail', () => {
    expect(parseIpv6('::ffff:192.168.1.1')).toEqual([0, 0, 0, 0, 0, 0xffff, 0xc0a8, 0x0101]);
    expect(parseIpv6('64:ff9b::127.0.0.1')).toEqual([0x64, 0xff9b, 0, 0, 0, 0, 0x7f00, 0x0001]);
  });

  it('strips a zone id', () => {
    expect(parseIpv6('fe80::1%eth0')).toEqual([0xfe80, 0, 0, 0, 0, 0, 0, 1]);
  });

  it('refuses malformed input', () => {
    expect(parseIpv6('1::2::3')).toBeNull();
    expect(parseIpv6('2001:db8')).toBeNull();
    expect(parseIpv6('gggg::1')).toBeNull();
    expect(parseIpv6('12345::1')).toBeNull();
    expect(parseIpv6('127.0.0.1')).toBeNull();
    expect(parseIpv6('')).toBeNull();
  });
});

describe('blockedIpv4Reason', () => {
  it('blocks the cloud metadata endpoint', () => {
    // The single most important address to refuse: it serves credentials to
    // anything that can make an HTTP request from the instance.
    expect(blockedIpv4Reason([169, 254, 169, 254])).toContain('metadata');
    expect(blockedIpv4Reason([169, 254, 0, 1])).toContain('link-local');
  });

  it('blocks loopback, private and this-host space', () => {
    expect(blockedIpv4Reason([127, 0, 0, 1])).toContain('loopback');
    expect(blockedIpv4Reason([10, 1, 2, 3])).toContain('private');
    expect(blockedIpv4Reason([172, 16, 0, 1])).toContain('private');
    expect(blockedIpv4Reason([172, 31, 255, 255])).toContain('private');
    expect(blockedIpv4Reason([192, 168, 1, 1])).toContain('private');
    expect(blockedIpv4Reason([0, 0, 0, 0])).toContain('this-host');
  });

  it('blocks carrier-grade NAT, multicast and reserved space', () => {
    expect(blockedIpv4Reason([100, 64, 0, 1])).toContain('NAT');
    expect(blockedIpv4Reason([224, 0, 0, 1])).toContain('multicast');
    expect(blockedIpv4Reason([240, 0, 0, 1])).toContain('reserved');
    expect(blockedIpv4Reason([255, 255, 255, 255])).toContain('reserved');
  });

  it('allows ordinary public addresses', () => {
    expect(blockedIpv4Reason([93, 184, 216, 34])).toBeNull();
    expect(blockedIpv4Reason([8, 8, 8, 8])).toBeNull();
    // 172.15 and 172.32 sit just outside the private /12.
    expect(blockedIpv4Reason([172, 15, 0, 1])).toBeNull();
    expect(blockedIpv4Reason([172, 32, 0, 1])).toBeNull();
    // 100.63 and 100.128 sit just outside the CGNAT /10.
    expect(blockedIpv4Reason([100, 63, 0, 1])).toBeNull();
    expect(blockedIpv4Reason([100, 128, 0, 1])).toBeNull();
  });
});

describe('blockedIpv6Reason', () => {
  const v6 = (s: string) => {
    const parsed = parseIpv6(s);
    if (!parsed) throw new Error(`${s} did not parse`);
    return parsed;
  };

  it('blocks loopback, unspecified, link-local and unique local', () => {
    expect(blockedIpv6Reason(v6('::1'))).toContain('loopback');
    expect(blockedIpv6Reason(v6('::'))).toContain('unspecified');
    expect(blockedIpv6Reason(v6('fe80::1'))).toContain('link-local');
    expect(blockedIpv6Reason(v6('fc00::1'))).toContain('unique local');
    expect(blockedIpv6Reason(v6('fd12:3456::1'))).toContain('unique local');
    expect(blockedIpv6Reason(v6('ff02::1'))).toContain('multicast');
  });

  it('unwraps IPv4-mapped addresses and applies the IPv4 rules', () => {
    // ::ffff:169.254.169.254 reaches the same metadata endpoint.
    expect(blockedIpv6Reason(v6('::ffff:169.254.169.254'))).toContain('metadata');
    expect(blockedIpv6Reason(v6('::ffff:127.0.0.1'))).toContain('loopback');
    expect(blockedIpv6Reason(v6('::ffff:10.0.0.1'))).toContain('private');
    expect(blockedIpv6Reason(v6('::ffff:93.184.216.34'))).toBeNull();
  });

  it('unwraps 6to4, Teredo and NAT64 embedded addresses', () => {
    // 2002:c0a8:0101:: embeds 192.168.1.1.
    expect(blockedIpv6Reason(v6('2002:c0a8:0101::'))).toContain('private');
    // 2002:7f00:0001:: embeds 127.0.0.1.
    expect(blockedIpv6Reason(v6('2002:7f00:0001::'))).toContain('loopback');
    expect(blockedIpv6Reason(v6('64:ff9b::169.254.169.254'))).toContain('metadata');
    expect(blockedIpv6Reason(v6('2001:0:c0a8:101::'))).toContain('private');
  });

  it('blocks documentation space', () => {
    expect(blockedIpv6Reason(v6('2001:db8::1'))).toContain('documentation');
  });

  it('allows an ordinary public IPv6 address', () => {
    expect(blockedIpv6Reason(v6('2606:2800:220:1:248:1893:25c8:1946'))).toBeNull();
  });
});

describe('blockedAddressReason', () => {
  it('handles bracketed IPv6', () => {
    expect(blockedAddressReason('[::1]')).toContain('loopback');
  });

  it('reports a hostname as not an IP address', () => {
    expect(blockedAddressReason('example.com')).toBe('not a recognizable IP address');
  });
});

describe('checkUrlShape: schemes, credentials and ports', () => {
  it('allows an ordinary https storefront URL', () => {
    const r = checkUrlShape('https://shop.example.bh/products?page=2');
    expect(r.ok).toBe(true);
  });

  it('refuses a non-http scheme', () => {
    for (const url of ['file:///etc/passwd', 'gopher://example.bh/', 'ftp://example.bh/x', 'data:text/html,x']) {
      expect(shapeReason(url), url).toBe('unsupported-scheme');
    }
  });

  it('refuses credentials in the URL', () => {
    expect(shapeReason('https://user:pass@shop.example.bh/')).toBe('credentials-in-url');
  });

  it('refuses a port that is not an HTTP port', () => {
    // These are internal services, not storefronts.
    for (const url of [
      'http://shop.example.bh:6379/',
      'http://shop.example.bh:5432/',
      'http://shop.example.bh:22/',
      'http://shop.example.bh:9200/',
    ]) {
      expect(shapeReason(url), url).toBe('port-not-allowed');
    }
  });

  it('allows the default and explicit HTTP ports', () => {
    expect(checkUrlShape('http://shop.example.bh/').ok).toBe(true);
    expect(checkUrlShape('https://shop.example.bh/').ok).toBe(true);
    expect(checkUrlShape('http://shop.example.bh:80/').ok).toBe(true);
    expect(checkUrlShape('https://shop.example.bh:443/').ok).toBe(true);
  });

  it('honours a widened port allowlist', () => {
    expect(checkUrlShape('http://shop.example.bh:8080/', { allowedPorts: [80, 443, 8080] }).ok).toBe(true);
  });

  it('refuses empty and unparseable input', () => {
    expect(shapeReason('')).toBe('empty');
    expect(shapeReason(null)).toBe('empty');
    expect(shapeReason('/relative')).toBe('unparseable');
    expect(shapeReason('not a url')).toBe('unparseable');
  });
});

describe('checkUrlShape: hostnames', () => {
  it('refuses localhost and internal namespaces', () => {
    for (const host of [
      'localhost',
      'api.localhost',
      'db.local',
      'service.internal',
      'metadata.google.internal',
      'box.lan',
      'thing.corp',
      'site.onion',
    ]) {
      expect(shapeReason(`http://${host}/`), host).toBe('blocked-hostname');
    }
  });

  it('refuses a single-label hostname, which resolves through search domains', () => {
    expect(shapeReason('http://intranet/')).toBe('unqualified-hostname');
    expect(shapeReason('http://db/')).toBe('unqualified-hostname');
  });

  it('refuses a private IP literal', () => {
    for (const host of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '169.254.169.254', '[::1]', '[fe80::1]']) {
      expect(shapeReason(`http://${host}/`), host).toBe('blocked-ip-literal');
    }
  });

  it('refuses the obfuscated forms of 127.0.0.1 that the URL parser normalizes', () => {
    // The WHATWG parser turns each of these into 127.0.0.1 before we see it,
    // which is exactly why classification happens on the parsed hostname.
    for (const host of ['2130706433', '0x7f000001', '127.1']) {
      const r = checkUrlShape(`http://${host}/`);
      expect(r.ok, host).toBe(false);
      if (!r.ok) expect(r.reason).toBe('blocked-ip-literal');
    }
  });

  it('allows a public IP literal', () => {
    expect(checkUrlShape('http://93.184.216.34/').ok).toBe(true);
  });

  it('is case-insensitive about the host', () => {
    expect(shapeReason('http://LOCALHOST/')).toBe('blocked-hostname');
    expect(shapeReason('http://API.LocalHost/')).toBe('blocked-hostname');
  });
});

describe('checkResolvedAddresses', () => {
  it('accepts an all-public record', () => {
    const r = checkResolvedAddresses(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']);
    expect(r.ok).toBe(true);
  });

  it('refuses when any address is private, not just the first', () => {
    // A round-robin record that mixes public and private answers must be
    // refused: which address gets connected to is not ours to choose.
    const r = checkResolvedAddresses(['93.184.216.34', '127.0.0.1']);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('blocked-resolved-address');
      expect(r.detail).toContain('127.0.0.1');
    }
  });

  it('refuses an empty record', () => {
    const r = checkResolvedAddresses([]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('dns-empty');
  });
});

describe('checkScrapeTarget', () => {
  it('allows a public host that resolves publicly', async () => {
    const r = await checkScrapeTarget('https://shop.example.bh/p/1', resolvesPublic);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.addresses).toEqual(['93.184.216.34']);
  });

  it('refuses a public-looking host that resolves to loopback', async () => {
    // This is the standard SSRF bypass: the name passes every textual check.
    const r = await checkScrapeTarget('https://totally-normal.example/', resolvesTo('127.0.0.1'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('blocked-resolved-address');
  });

  it('refuses a host that resolves to the metadata endpoint', async () => {
    const r = await checkScrapeTarget('https://shop.example.bh/', resolvesTo('169.254.169.254'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toContain('metadata');
  });

  it('refuses a host whose AAAA record is private even when its A record is fine', async () => {
    const r = await checkScrapeTarget('https://shop.example.bh/', resolvesTo('93.184.216.34', 'fd00::1'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('blocked-resolved-address');
  });

  it('reports a resolution failure rather than proceeding', async () => {
    const r = await checkScrapeTarget('https://shop.example.bh/', async () => {
      throw new Error('ENOTFOUND');
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('dns-failed');
  });

  it('does not resolve an IP literal', async () => {
    let called = false;
    const r = await checkScrapeTarget('https://93.184.216.34/', async () => {
      called = true;
      return ['127.0.0.1'];
    });
    expect(r.ok).toBe(true);
    expect(called).toBe(false);
  });

  it('refuses on shape before ever resolving', async () => {
    let called = false;
    const r = await checkScrapeTarget('http://localhost/', async () => {
      called = true;
      return ['93.184.216.34'];
    });
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
  });
});

describe('checkRedirectHop', () => {
  const from = new URL('https://shop.example.bh/p/1');

  it('allows a redirect to another public page', async () => {
    const r = await checkRedirectHop({
      location: 'https://shop.example.bh/p/2',
      from,
      hopNumber: 1,
      lookup: resolvesPublic,
    });
    expect(r.ok).toBe(true);
  });

  it('refuses a redirect to the metadata endpoint', async () => {
    // A public first hop redirecting inward is the standard way around a
    // check performed only on the original URL.
    const r = await checkRedirectHop({
      location: 'http://169.254.169.254/latest/meta-data/',
      from,
      hopNumber: 1,
      lookup: resolvesPublic,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('blocked-ip-literal');
  });

  it('refuses a redirect to a non-http scheme', async () => {
    const r = await checkRedirectHop({ location: 'file:///etc/passwd', from, hopNumber: 1, lookup: resolvesPublic });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('unsupported-scheme');
  });

  it('resolves a relative Location header against the current URL', async () => {
    const r = await checkRedirectHop({ location: '/p/3', from, hopNumber: 1, lookup: resolvesPublic });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.url.toString()).toBe('https://shop.example.bh/p/3');
  });

  it('refuses a redirect whose host resolves privately', async () => {
    const r = await checkRedirectHop({
      location: 'https://elsewhere.example/',
      from,
      hopNumber: 1,
      lookup: resolvesTo('10.0.0.5'),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('blocked-resolved-address');
  });

  it('stops after the redirect budget', async () => {
    const r = await checkRedirectHop({
      location: 'https://shop.example.bh/p/9',
      from,
      hopNumber: 6,
      lookup: resolvesPublic,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('too-many-redirects');
  });

  it('honours a custom redirect budget', async () => {
    const r = await checkRedirectHop({
      location: 'https://shop.example.bh/p/9',
      from,
      hopNumber: 2,
      lookup: resolvesPublic,
      options: { maxRedirects: 1 },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('too-many-redirects');
  });
});
