// ===========================================
// Bounded, address-pinned HTTP fetch
// ===========================================
//
// This is the only way the worker is allowed to reach a scrape target.
//
// It closes the gap left open by the guard alone. The guard checks the
// addresses a hostname resolves to, but between that check and the connection
// the name could resolve to something else — DNS rebinding. So this does not
// let the socket resolve the name again: it PINS the connection to the exact
// address the guard approved, by overriding the lookup the agent would use.
// SNI and the Host header still carry the hostname, so virtual hosting and
// TLS verification work normally.
//
// It is also bounded on every axis a remote server controls:
//
//  * Time: a whole-request deadline, not just a connect timeout, so a server
//    that dribbles one byte a second cannot hold the worker open.
//  * Bytes: the body is capped and the socket destroyed on breach, so a
//    multi-gigabyte response cannot exhaust memory.
//  * Redirects: followed manually, with the full guard re-run on each hop.
//
// node:https is used rather than fetch() because fetch gives no way to pin the
// resolved address, which is the whole point.

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import {
  checkRedirectHop,
  checkScrapeTarget,
  type GuardOptions,
  type TargetCheck,
} from '../../src/lib/scraper/net-guard.ts';
import { resolveAllAddresses } from './dns.ts';

export interface GuardedFetchOptions extends GuardOptions {
  /** Whole-request deadline in milliseconds, including redirects. */
  timeoutMs?: number;
  /** Hard cap on the response body. The socket is destroyed on breach. */
  maxResponseBytes?: number;
  /** Request headers. A User-Agent is supplied if absent. */
  headers?: Record<string, string>;
  /**
   * Overrides the guard, for tests only. Production callers leave this unset
   * so the real net-guard applies. A test server on loopback cannot be
   * reached with the real guard, which is correct and is itself tested.
   */
  guard?: {
    checkTarget: (url: string) => Promise<TargetCheck>;
    checkHop: (location: string, from: URL, hop: number) => Promise<TargetCheck>;
  };
}

export interface GuardedResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: Buffer;
  /** The URL actually fetched, after redirects. */
  readonly finalUrl: string;
  /** The address the socket was pinned to. */
  readonly address: string;
  /** True when the body hit maxResponseBytes and was cut short. */
  readonly truncated: boolean;
  /** Every URL in the chain, first to last. */
  readonly chain: readonly string[];
}

export class GuardedFetchError extends Error {
  constructor(
    message: string,
    readonly reason: string,
    readonly url?: string
  ) {
    super(message);
    this.name = 'GuardedFetchError';
  }
}

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 5;

/** Identifies the scraper honestly and gives site owners somewhere to look. */
const DEFAULT_USER_AGENT = 'ShopEzBot/1.0 (+https://github.com/akeelebrahim/ShopEz)';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function defaultGuard(options: GuardOptions) {
  return {
    checkTarget: (url: string) => checkScrapeTarget(url, resolveAllAddresses, options),
    checkHop: (location: string, from: URL, hop: number) =>
      checkRedirectHop({ location, from, hopNumber: hop, lookup: resolveAllAddresses, options }),
  };
}

/**
 * Fetches a scrape target under the guard and the bounds above.
 *
 * Throws GuardedFetchError when the guard refuses, a bound is exceeded, or the
 * transport fails. A non-2xx status is RETURNED rather than thrown, because a
 * 404 on one product page is a fact the caller should record, not a crash.
 */
export async function guardedFetch(url: string, options: GuardedFetchOptions = {}): Promise<GuardedResponse> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const guard = options.guard ?? defaultGuard({ ...options, maxRedirects });

  // One deadline for the whole chain. A per-hop timeout would let a chain of
  // slow redirects add up to far longer than the caller asked for.
  const deadline = Date.now() + timeoutMs;

  const chain: string[] = [];
  let current = url;
  let hop = 0;

  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new GuardedFetchError(`Deadline of ${timeoutMs}ms exceeded`, 'timeout', current);
    }

    const checked = hop === 0 ? await guard.checkTarget(current) : await guard.checkHop(current, new URL(chain[chain.length - 1]), hop);

    if (!checked.ok) {
      throw new GuardedFetchError(`Refused ${current}: ${checked.detail}`, checked.reason, current);
    }

    chain.push(checked.url.toString());

    const response = await sendOnce({
      url: checked.url,
      // The guard returns every approved address; pin to the first. They were
      // all checked, so any is acceptable, and pinning to one keeps the
      // connection on an address that was actually validated.
      address: checked.addresses[0],
      timeoutMs: Math.max(remaining, 1),
      maxResponseBytes,
      headers: options.headers,
    });

    const location = response.headers.location;
    const locationValue = Array.isArray(location) ? location[0] : location;

    if (REDIRECT_STATUSES.has(response.status) && locationValue) {
      hop += 1;
      if (hop > maxRedirects) {
        throw new GuardedFetchError(`Refused after ${maxRedirects} redirects`, 'too-many-redirects', current);
      }
      current = locationValue;
      continue;
    }

    return {
      status: response.status,
      headers: response.headers,
      body: response.body,
      finalUrl: checked.url.toString(),
      address: checked.addresses[0],
      truncated: response.truncated,
      chain,
    };
  }
}

interface SendOnceArgs {
  url: URL;
  address: string;
  timeoutMs: number;
  maxResponseBytes: number;
  headers?: Record<string, string>;
}

interface SendOnceResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  truncated: boolean;
}

/** One request, to a pinned address, with byte and time caps. */
function sendOnce(args: SendOnceArgs): Promise<SendOnceResult> {
  const { url, address, timeoutMs, maxResponseBytes, headers } = args;
  const isHttps = url.protocol === 'https:';
  const send = isHttps ? httpsRequest : httpRequest;

  // Hand the agent the address the guard approved instead of letting it
  // resolve the name again. This is what closes the rebinding window.
  const family = address.includes(':') ? 6 : 4;
  // Node calls this with `all: true` when autoSelectFamily is on, which is the
  // default from Node 20, and then expects an array of candidates rather than
  // a single address. Both shapes are answered so the pin holds either way.
  const pinnedLookup = ((
    _hostname: string,
    opts: { all?: boolean } | undefined,
    callback: (err: Error | null, ...rest: unknown[]) => void
  ) => {
    if (opts?.all) {
      callback(null, [{ address, family }]);
    } else {
      callback(null, address, family);
    }
  }) as unknown as LookupFunction;

  return new Promise<SendOnceResult>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const req = send(
      url,
      {
        method: 'GET',
        lookup: pinnedLookup,
        // SNI must be the hostname, not the pinned address, or TLS
        // verification fails against a correctly configured server.
        servername: isHttps ? url.hostname : undefined,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'identity',
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let received = 0;
        let truncated = false;

        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > maxResponseBytes) {
            // Keep only up to the cap, then stop reading entirely.
            const keep = maxResponseBytes - (received - chunk.length);
            if (keep > 0) chunks.push(chunk.subarray(0, keep));
            truncated = true;
            res.destroy();
            req.destroy();
            finish(() =>
              resolve({
                status: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks),
                truncated,
              })
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () =>
          finish(() =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks),
              truncated,
            })
          )
        );

        res.on('error', (error) =>
          finish(() => reject(new GuardedFetchError(`Response failed: ${error.message}`, 'transport', url.toString())))
        );
      }
    );

    // A whole-request timer, not a socket-idle timer: a server trickling one
    // byte per second resets an idle timer forever but not this.
    const timer = setTimeout(() => {
      req.destroy();
      finish(() => reject(new GuardedFetchError(`Request exceeded ${timeoutMs}ms`, 'timeout', url.toString())));
    }, timeoutMs);
    timer.unref?.();

    const clear = () => clearTimeout(timer);
    req.on('close', clear);

    req.on('error', (error) =>
      finish(() => {
        clear();
        reject(new GuardedFetchError(`Request failed: ${error.message}`, 'transport', url.toString()));
      })
    );

    req.end();
  });
}
