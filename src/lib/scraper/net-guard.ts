// ===========================================
// Scrape target network guard (SSRF defence)
// ===========================================
//
// A scraper fetches URLs that an administrator typed, and then follows
// redirects and loads subresources chosen by the remote page. All three are
// attacker-influenced, so every one of them is checked here before a socket is
// opened.
//
// The threat is a request that leaves the intended public internet and reaches
// something private: a database on the same VPC, a metadata endpoint such as
// 169.254.169.254 that hands out cloud credentials, or a service on localhost.
//
// Two checks are needed, and BOTH are required:
//
//  1. The URL's shape: scheme, port, credentials, and hostname.
//  2. The addresses the hostname actually resolves to. A public-looking name
//     can resolve to 127.0.0.1, and that is the normal SSRF bypass. EVERY
//     resolved address is checked, not just the first, because a round-robin
//     record can mix a public and a private answer.
//
// This module holds no Node or browser APIs, so it is testable offline and the
// DNS lookup is injected by the caller. The worker supplies the real resolver.
// Resolve-then-connect still leaves a DNS rebinding window, which is why the
// worker must also pin the connection to the address it checked.

export type BlockReason =
  | 'empty'
  | 'unparseable'
  | 'unsupported-scheme'
  | 'credentials-in-url'
  | 'missing-host'
  | 'port-not-allowed'
  | 'blocked-hostname'
  | 'unqualified-hostname'
  | 'blocked-ip-literal'
  | 'dns-failed'
  | 'dns-empty'
  | 'blocked-resolved-address'
  | 'too-many-redirects';

export interface GuardFailure {
  readonly ok: false;
  readonly reason: BlockReason;
  /** Human-readable detail, safe to log. */
  readonly detail: string;
}

export type ShapeResult = { readonly ok: true; readonly url: URL } | GuardFailure;

function deny(reason: BlockReason, detail: string): GuardFailure {
  return { ok: false, reason, detail };
}

// ===========================================
// IP literal parsing
// ===========================================

/**
 * Strict dotted-quad parsing. Leading zeros are REJECTED rather than accepted,
 * because "0177.0.0.1" is octal to some resolvers and decimal to others, and
 * that disagreement is a bypass. The WHATWG URL parser already normalizes the
 * decimal and hex forms ("2130706433", "0x7f000001") to dotted quad before we
 * see them.
 */
export function parseIpv4(input: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(input);
  if (!m) return null;
  const octets: number[] = [];
  for (let i = 1; i <= 4; i++) {
    const part = m[i];
    if (part.length > 1 && part[0] === '0') return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

function parseHexGroup(group: string): number | null {
  if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
  return parseInt(group, 16);
}

/** Parses an IPv6 literal into eight 16-bit groups. Brackets must be stripped. */
export function parseIpv6(input: string): number[] | null {
  let s = input;

  // A zone id ("%eth0") is not part of the address.
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  if (s === '' || !s.includes(':')) return null;

  // Rewrite an embedded IPv4 tail ("::ffff:192.168.1.1") into two hex groups.
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIpv4(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    s = `${s.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  let head: string[];
  let rest: string[];
  const doubleIdx = s.indexOf('::');
  if (doubleIdx >= 0) {
    if (s.indexOf('::', doubleIdx + 1) >= 0) return null; // only one "::" allowed
    const headStr = s.slice(0, doubleIdx);
    const restStr = s.slice(doubleIdx + 2);
    head = headStr === '' ? [] : headStr.split(':');
    rest = restStr === '' ? [] : restStr.split(':');
    if (head.length + rest.length > 7) return null;
  } else {
    head = s.split(':');
    rest = [];
    if (head.length !== 8) return null;
  }

  const groups: number[] = [];
  for (const g of head) {
    const v = parseHexGroup(g);
    if (v === null) return null;
    groups.push(v);
  }
  for (let i = head.length + rest.length; i < 8; i++) groups.push(0);
  for (const g of rest) {
    const v = parseHexGroup(g);
    if (v === null) return null;
    groups.push(v);
  }
  return groups.length === 8 ? groups : null;
}

// ===========================================
// Address classification
// ===========================================

interface Range {
  readonly label: string;
  readonly test: (o: number[]) => boolean;
}

/**
 * IPv4 space that must never be fetched. 169.254.0.0/16 is the important one:
 * it carries the cloud instance metadata endpoint 169.254.169.254, which hands
 * out credentials to anything that can make an HTTP request.
 */
const BLOCKED_IPV4: readonly Range[] = [
  { label: 'this-host (0.0.0.0/8)', test: (o) => o[0] === 0 },
  { label: 'private (10.0.0.0/8)', test: (o) => o[0] === 10 },
  { label: 'carrier-grade NAT (100.64.0.0/10)', test: (o) => o[0] === 100 && o[1] >= 64 && o[1] <= 127 },
  { label: 'loopback (127.0.0.0/8)', test: (o) => o[0] === 127 },
  { label: 'link-local, includes cloud metadata (169.254.0.0/16)', test: (o) => o[0] === 169 && o[1] === 254 },
  { label: 'private (172.16.0.0/12)', test: (o) => o[0] === 172 && o[1] >= 16 && o[1] <= 31 },
  { label: 'IETF protocol assignments (192.0.0.0/24)', test: (o) => o[0] === 192 && o[1] === 0 && o[2] === 0 },
  { label: 'documentation (192.0.2.0/24)', test: (o) => o[0] === 192 && o[1] === 0 && o[2] === 2 },
  { label: '6to4 relay anycast (192.88.99.0/24)', test: (o) => o[0] === 192 && o[1] === 88 && o[2] === 99 },
  { label: 'private (192.168.0.0/16)', test: (o) => o[0] === 192 && o[1] === 168 },
  { label: 'benchmarking (198.18.0.0/15)', test: (o) => o[0] === 198 && (o[1] === 18 || o[1] === 19) },
  { label: 'documentation (198.51.100.0/24)', test: (o) => o[0] === 198 && o[1] === 51 && o[2] === 100 },
  { label: 'documentation (203.0.113.0/24)', test: (o) => o[0] === 203 && o[1] === 0 && o[2] === 113 },
  { label: 'multicast (224.0.0.0/4)', test: (o) => o[0] >= 224 && o[0] <= 239 },
  { label: 'reserved (240.0.0.0/4)', test: (o) => o[0] >= 240 },
];

/** Returns a reason when the IPv4 address must not be fetched. */
export function blockedIpv4Reason(octets: number[]): string | null {
  for (const range of BLOCKED_IPV4) {
    if (range.test(octets)) return range.label;
  }
  return null;
}

/**
 * Returns a reason when the IPv6 address must not be fetched.
 *
 * Several IPv6 forms embed an IPv4 address. Each is unwrapped and the IPv4
 * rules applied, because "::ffff:169.254.169.254" reaches the same metadata
 * endpoint as the bare IPv4 address.
 */
export function blockedIpv6Reason(groups: number[]): string | null {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  const isZeroPrefix6 = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;

  if (groups.every((g) => g === 0)) return 'unspecified (::)';
  if (isZeroPrefix6 && g5 === 0 && g6 === 0 && g7 === 1) return 'loopback (::1)';

  // IPv4-mapped ::ffff:0:0/96 and the deprecated IPv4-compatible ::/96.
  if (isZeroPrefix6 && (g5 === 0xffff || g5 === 0)) {
    const embedded = [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff];
    const reason = blockedIpv4Reason(embedded);
    const form = g5 === 0xffff ? 'IPv4-mapped' : 'IPv4-compatible';
    if (reason) return `${form} ${reason}`;
    return null;
  }

  if ((g0 & 0xff00) === 0xff00) return 'multicast (ff00::/8)';
  if ((g0 & 0xffc0) === 0xfe80) return 'link-local (fe80::/10)';
  if ((g0 & 0xffc0) === 0xfec0) return 'site-local (fec0::/10)';
  if ((g0 & 0xfe00) === 0xfc00) return 'unique local (fc00::/7)';
  if (g0 === 0x2001 && g1 === 0x0db8) return 'documentation (2001:db8::/32)';
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return 'discard (100::/64)';

  // Teredo 2001::/32 embeds an IPv4 server address in groups 2 and 3.
  if (g0 === 0x2001 && g1 === 0x0000) {
    const embedded = [g2 >> 8, g2 & 0xff, g3 >> 8, g3 & 0xff];
    const reason = blockedIpv4Reason(embedded);
    return reason ? `Teredo ${reason}` : 'Teredo tunnel (2001::/32)';
  }

  // 6to4 2002::/16 embeds its IPv4 address in groups 1 and 2.
  if (g0 === 0x2002) {
    const embedded = [g1 >> 8, g1 & 0xff, g2 >> 8, g2 & 0xff];
    const reason = blockedIpv4Reason(embedded);
    return reason ? `6to4 ${reason}` : '6to4 tunnel (2002::/16)';
  }

  // NAT64 64:ff9b::/96 embeds its IPv4 address in the last 32 bits.
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    const embedded = [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff];
    const reason = blockedIpv4Reason(embedded);
    return reason ? `NAT64 ${reason}` : null;
  }

  return null;
}

/**
 * Classifies any address string. Returns a reason when it must not be
 * fetched, or null when it is an acceptable public address.
 */
export function blockedAddressReason(address: string): string | null {
  const bare = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;

  const v4 = parseIpv4(bare);
  if (v4) return blockedIpv4Reason(v4);

  const v6 = parseIpv6(bare);
  if (v6) return blockedIpv6Reason(v6);

  return 'not a recognizable IP address';
}

// ===========================================
// Hostname rules
// ===========================================

/** Names that resolve inside a network rather than on the public internet. */
const BLOCKED_HOST_SUFFIXES: readonly string[] = [
  '.localhost',
  '.local',
  '.internal',
  '.intranet',
  '.lan',
  '.home',
  '.home.arpa',
  '.corp',
  '.onion',
  '.localdomain',
];

const BLOCKED_HOST_EXACT: readonly string[] = [
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'instance-data',
];

// ===========================================
// Shape validation
// ===========================================

export interface GuardOptions {
  /**
   * Ports that may be fetched. Default is the two HTTP ports only: a scrape
   * target on 6379 or 5432 is a request at an internal service, not a
   * storefront.
   */
  allowedPorts?: readonly number[];
  /** Maximum redirect hops. Each hop is re-validated in full. */
  maxRedirects?: number;
}

const DEFAULT_ALLOWED_PORTS: readonly number[] = [80, 443];
const DEFAULT_MAX_REDIRECTS = 5;

/**
 * Checks everything about a URL that can be checked without touching the
 * network. Call `checkResolvedAddresses` as well before connecting.
 */
export function checkUrlShape(input: string | null | undefined, options: GuardOptions = {}): ShapeResult {
  const allowedPorts = options.allowedPorts ?? DEFAULT_ALLOWED_PORTS;

  const raw = input == null ? '' : String(input).trim();
  if (raw === '') return deny('empty', 'No URL supplied');

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return deny('unparseable', 'Not a valid absolute URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return deny('unsupported-scheme', `Scheme ${url.protocol} is not fetchable`);
  }
  if (url.username !== '' || url.password !== '') {
    return deny('credentials-in-url', 'Credentials in a URL are never followed');
  }

  const hostname = url.hostname.toLowerCase();
  if (hostname === '') return deny('missing-host', 'URL has no host');

  const port = url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port);
  if (!allowedPorts.includes(port)) {
    return deny('port-not-allowed', `Port ${port} is not in the allowed set (${allowedPorts.join(', ')})`);
  }

  // An IP literal skips DNS, so it must be classified here.
  const literalReason = blockedAddressReason(hostname);
  if (literalReason === null) {
    // A usable public IP literal. Allowed, though a hostname is preferable.
    return { ok: true, url };
  }
  if (literalReason !== 'not a recognizable IP address') {
    return deny('blocked-ip-literal', `Host is a blocked address: ${literalReason}`);
  }

  if (BLOCKED_HOST_EXACT.includes(hostname)) {
    return deny('blocked-hostname', `Host ${hostname} is an internal name`);
  }
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (hostname.endsWith(suffix)) {
      return deny('blocked-hostname', `Host suffix ${suffix} is an internal namespace`);
    }
  }
  if (!hostname.includes('.')) {
    // A single label resolves through internal search domains.
    return deny('unqualified-hostname', `Host ${hostname} is not fully qualified`);
  }

  return { ok: true, url };
}

// ===========================================
// Resolved address validation
// ===========================================

export type AddressCheck = { readonly ok: true; readonly addresses: readonly string[] } | GuardFailure;

/**
 * Checks the addresses a hostname resolved to.
 *
 * Every address must be acceptable. One private answer in an otherwise public
 * record is enough to refuse the fetch, because which address gets connected
 * to is not ours to choose.
 */
export function checkResolvedAddresses(addresses: readonly string[]): AddressCheck {
  if (addresses.length === 0) return deny('dns-empty', 'Hostname resolved to no addresses');

  for (const address of addresses) {
    const reason = blockedAddressReason(address);
    if (reason !== null) {
      return deny('blocked-resolved-address', `Resolved to ${address}: ${reason}`);
    }
  }
  return { ok: true, addresses };
}

/** Resolves a hostname to every A and AAAA address. Supplied by the worker. */
export type DnsLookup = (hostname: string) => Promise<readonly string[]>;

export type TargetCheck =
  | { readonly ok: true; readonly url: URL; readonly addresses: readonly string[] }
  | GuardFailure;

/**
 * Full pre-connection check: URL shape, then the addresses the host resolves
 * to. The caller must connect to one of the returned addresses rather than
 * resolving the name again, or a rebind between the two lookups reopens the
 * hole this closes.
 */
export async function checkScrapeTarget(
  input: string | null | undefined,
  lookup: DnsLookup,
  options: GuardOptions = {}
): Promise<TargetCheck> {
  const shape = checkUrlShape(input, options);
  if (!shape.ok) return shape;

  const hostname = shape.url.hostname.toLowerCase();

  // An IP literal that passed the shape check needs no resolution.
  if (blockedAddressReason(hostname) === null) {
    return { ok: true, url: shape.url, addresses: [hostname] };
  }

  let addresses: readonly string[];
  try {
    addresses = await lookup(hostname);
  } catch (error) {
    return deny('dns-failed', `Could not resolve ${hostname}: ${(error as Error).message}`);
  }

  const checked = checkResolvedAddresses(addresses);
  if (!checked.ok) return checked;

  return { ok: true, url: shape.url, addresses: checked.addresses };
}

/**
 * Validates a redirect hop. The destination gets the same full check as the
 * original target, because a public first hop that redirects to
 * http://169.254.169.254/ is the standard way around a check done only once.
 */
export async function checkRedirectHop(args: {
  location: string;
  from: URL;
  hopNumber: number;
  lookup: DnsLookup;
  options?: GuardOptions;
}): Promise<TargetCheck> {
  const { location, from, hopNumber, lookup, options = {} } = args;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;

  if (hopNumber > maxRedirects) {
    return deny('too-many-redirects', `Refused after ${maxRedirects} redirects`);
  }

  // A Location header may be relative, so resolve it against the current URL.
  let absolute: string;
  try {
    absolute = new URL(location, from).toString();
  } catch {
    return deny('unparseable', `Redirect target is not a valid URL: ${location}`);
  }

  return checkScrapeTarget(absolute, lookup, options);
}
