import { createServer, type Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GuardedFetchError, guardedFetch, type GuardedFetchOptions } from './guarded-fetch.ts';
import { checkRedirectHop, checkScrapeTarget, type TargetCheck } from '../../src/lib/scraper/net-guard.ts';

// The test server runs on loopback, which the real guard refuses — correctly,
// and that refusal is itself asserted at the end of this file. To exercise the
// fetch mechanics (pinning, byte caps, deadlines, redirect handling) the guard
// is replaced with one that allows exactly this server and nothing else.
// The guard's own address rules have their own 49 tests.
function loopbackGuard(port: number): NonNullable<GuardedFetchOptions['guard']> {
  const allow = async (raw: string, base?: URL): Promise<TargetCheck> => {
    let url: URL;
    try {
      url = new URL(raw, base);
    } catch {
      return { ok: false, reason: 'unparseable', detail: `bad url ${raw}` };
    }
    if (url.protocol !== 'http:') {
      return { ok: false, reason: 'unsupported-scheme', detail: `scheme ${url.protocol}` };
    }
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      return { ok: false, reason: 'blocked-hostname', detail: `host ${url.hostname} is not the test server` };
    }
    if (url.port !== String(port)) {
      return { ok: false, reason: 'port-not-allowed', detail: `port ${url.port}` };
    }
    return { ok: true, url, addresses: ['127.0.0.1'] };
  };

  return {
    checkTarget: (url) => allow(url),
    checkHop: (location, from) => allow(location, from),
  };
}

let server: Server;
let port: number;
let base: string;
/** Hostnames the server was asked for, to prove the Host header survives pinning. */
const seenHosts: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'unknown'}`);
    seenHosts.push(req.headers.host ?? '');

    switch (url.pathname) {
      case '/ok':
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>BHD 0.650</body></html>');
        return;

      case '/headers':
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ua: req.headers['user-agent'], host: req.headers.host }));
        return;

      case '/missing':
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('no such product');
        return;

      case '/huge': {
        // Ten megabytes, far past any cap the tests set.
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        const chunk = 'x'.repeat(64 * 1024);
        let sent = 0;
        const pump = () => {
          while (sent < 10 * 1024 * 1024) {
            sent += chunk.length;
            if (!res.write(chunk)) {
              res.once('drain', pump);
              return;
            }
          }
          res.end();
        };
        pump();
        return;
      }

      case '/trickle': {
        // One byte at a time, forever: resets an idle timer but not a deadline.
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        const timer = setInterval(() => res.write('.'), 50);
        res.on('close', () => clearInterval(timer));
        return;
      }

      case '/redirect-once':
        res.writeHead(302, { Location: `${base}/ok` });
        res.end();
        return;

      case '/redirect-relative':
        res.writeHead(302, { Location: '/ok' });
        res.end();
        return;

      case '/redirect-loop':
        res.writeHead(302, { Location: `${base}/redirect-loop` });
        res.end();
        return;

      case '/redirect-outward':
        // The classic inward redirect from a page that itself looked fine.
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        return;

      case '/redirect-scheme':
        res.writeHead(302, { Location: 'file:///etc/passwd' });
        res.end();
        return;

      default:
        res.writeHead(500);
        res.end('unexpected path');
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  base = `http://localhost:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function opts(extra: Partial<GuardedFetchOptions> = {}): GuardedFetchOptions {
  return { guard: loopbackGuard(port), timeoutMs: 5000, ...extra };
}

describe('guardedFetch: ordinary responses', () => {
  it('fetches a page and returns the body', async () => {
    const res = await guardedFetch(`${base}/ok`, opts());
    expect(res.status).toBe(200);
    expect(res.body.toString()).toContain('BHD 0.650');
    expect(res.truncated).toBe(false);
    expect(res.chain).toEqual([`${base}/ok`]);
  });

  it('returns a non-2xx status rather than throwing', async () => {
    // A 404 on one product page is a fact to record, not a crash.
    const res = await guardedFetch(`${base}/missing`, opts());
    expect(res.status).toBe(404);
    expect(res.body.toString()).toContain('no such product');
  });

  it('pins the connection but still sends the hostname', async () => {
    // The socket goes to 127.0.0.1 while the Host header says localhost, so
    // virtual hosting and TLS verification keep working.
    const res = await guardedFetch(`${base}/headers`, opts());
    const payload = JSON.parse(res.body.toString()) as { ua: string; host: string };
    expect(res.address).toBe('127.0.0.1');
    expect(payload.host).toBe(`localhost:${port}`);
  });

  it('identifies itself with a User-Agent', async () => {
    const res = await guardedFetch(`${base}/headers`, opts());
    const payload = JSON.parse(res.body.toString()) as { ua: string };
    expect(payload.ua).toContain('ShopEzBot');
  });

  it('allows the caller to override headers', async () => {
    const res = await guardedFetch(`${base}/headers`, opts({ headers: { 'User-Agent': 'CustomAgent/2.0' } }));
    const payload = JSON.parse(res.body.toString()) as { ua: string };
    expect(payload.ua).toBe('CustomAgent/2.0');
  });
});

describe('guardedFetch: bounds', () => {
  it('caps the body and reports truncation instead of exhausting memory', async () => {
    const res = await guardedFetch(`${base}/huge`, opts({ maxResponseBytes: 64 * 1024 }));
    expect(res.truncated).toBe(true);
    expect(res.body.length).toBeLessThanOrEqual(64 * 1024);
    expect(res.body.length).toBeGreaterThan(0);
  });

  it('gives back exactly the cap, not a chunk more', async () => {
    const cap = 1000;
    const res = await guardedFetch(`${base}/huge`, opts({ maxResponseBytes: cap }));
    expect(res.body.length).toBe(cap);
  });

  it('abandons a server that trickles bytes forever', async () => {
    // An idle timer would be reset by every byte; a whole-request deadline
    // is not.
    const started = Date.now();
    await expect(guardedFetch(`${base}/trickle`, opts({ timeoutMs: 600 }))).rejects.toMatchObject({
      reason: 'timeout',
    });
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it('throws GuardedFetchError, carrying the reason', async () => {
    const error = await guardedFetch(`${base}/trickle`, opts({ timeoutMs: 400 })).catch((e) => e);
    expect(error).toBeInstanceOf(GuardedFetchError);
    expect((error as GuardedFetchError).reason).toBe('timeout');
  });
});

describe('guardedFetch: redirects', () => {
  it('follows a redirect and records the chain', async () => {
    const res = await guardedFetch(`${base}/redirect-once`, opts());
    expect(res.status).toBe(200);
    expect(res.finalUrl).toBe(`${base}/ok`);
    expect(res.chain).toEqual([`${base}/redirect-once`, `${base}/ok`]);
  });

  it('resolves a relative Location header', async () => {
    const res = await guardedFetch(`${base}/redirect-relative`, opts());
    expect(res.status).toBe(200);
    expect(res.finalUrl).toBe(`${base}/ok`);
  });

  it('stops a redirect loop at the budget', async () => {
    await expect(guardedFetch(`${base}/redirect-loop`, opts({ maxRedirects: 3 }))).rejects.toMatchObject({
      reason: 'too-many-redirects',
    });
  });

  it('re-checks each hop, so a redirect inward is refused', async () => {
    // /redirect-outward is itself allowed; its destination is not. Without a
    // per-hop check this is how the guard gets bypassed.
    const error = await guardedFetch(`${base}/redirect-outward`, opts()).catch((e) => e);
    expect(error).toBeInstanceOf(GuardedFetchError);
    expect((error as GuardedFetchError).url).toContain('169.254.169.254');
  });

  it('refuses a redirect to a non-http scheme', async () => {
    await expect(guardedFetch(`${base}/redirect-scheme`, opts())).rejects.toMatchObject({
      reason: 'unsupported-scheme',
    });
  });

  it('spends one deadline across the whole chain', async () => {
    // Two hops must not each get the full timeout.
    const started = Date.now();
    await guardedFetch(`${base}/redirect-once`, opts({ timeoutMs: 3000 }));
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe('guardedFetch: the real guard', () => {
  it('refuses the loopback test server, which is why these tests inject a guard', async () => {
    // Proves the production wiring: with no guard override, the real
    // net-guard applies and this server is unreachable. The reason here is
    // the port, which the guard checks before the address.
    const error = await guardedFetch(`http://127.0.0.1:${port}/ok`, { timeoutMs: 2000 }).catch((e) => e);
    expect(error).toBeInstanceOf(GuardedFetchError);
    expect((error as GuardedFetchError).reason).toBe('port-not-allowed');
  });

  it('refuses loopback itself, on an allowed port', async () => {
    const error = await guardedFetch('http://127.0.0.1/products', { timeoutMs: 2000 }).catch((e) => e);
    expect((error as GuardedFetchError).reason).toBe('blocked-ip-literal');
  });

  it('refuses the cloud metadata endpoint', async () => {
    const error = await guardedFetch('http://169.254.169.254/latest/meta-data/', { timeoutMs: 2000 }).catch((e) => e);
    expect((error as GuardedFetchError).reason).toBe('blocked-ip-literal');
    expect((error as GuardedFetchError).message).toContain('metadata');
  });

  it('refuses a non-public hostname before any connection', async () => {
    const error = await guardedFetch('http://db.internal/products', { timeoutMs: 2000 }).catch((e) => e);
    expect((error as GuardedFetchError).reason).toBe('blocked-hostname');
  });

  it('refuses a non-HTTP port', async () => {
    const error = await guardedFetch('https://shop.example.bh:6379/', { timeoutMs: 2000 }).catch((e) => e);
    expect((error as GuardedFetchError).reason).toBe('port-not-allowed');
  });

  it('wires the real resolver, failing closed on a name that does not resolve', async () => {
    const error = await guardedFetch('https://this-name-should-not-resolve.invalid/', { timeoutMs: 4000 }).catch(
      (e) => e
    );
    expect(error).toBeInstanceOf(GuardedFetchError);
    expect((error as GuardedFetchError).reason).toBe('dns-failed');
  });
});

describe('net-guard integration points used by the worker', () => {
  it('checkScrapeTarget accepts the real resolver signature', async () => {
    const result = await checkScrapeTarget('https://shop.example.bh/', async () => ['93.184.216.34']);
    expect(result.ok).toBe(true);
  });

  it('checkRedirectHop accepts the real resolver signature', async () => {
    const result = await checkRedirectHop({
      location: 'https://shop.example.bh/p/2',
      from: new URL('https://shop.example.bh/p/1'),
      hopNumber: 1,
      lookup: async () => ['93.184.216.34'],
    });
    expect(result.ok).toBe(true);
  });
});
