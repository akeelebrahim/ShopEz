// ===========================================
// Real DNS resolution for the scrape guard
// ===========================================
//
// The guard in src/lib/scraper/net-guard.ts takes an injected lookup so it can
// be tested offline. This supplies the real one.
//
// It resolves A and AAAA records TOGETHER and returns every address, because
// the guard must judge all of them: a record that mixes a public and a private
// answer has to be refused, and which address the OS would have picked is not
// something we get to choose.

import { Resolver } from 'node:dns/promises';

export interface DnsOptions {
  /** Milliseconds before resolution is abandoned. */
  timeoutMs?: number;
}

const DEFAULT_DNS_TIMEOUT_MS = 5000;

/**
 * Resolves a hostname to every A and AAAA address.
 *
 * A family that returns no records is not an error; a hostname with only an A
 * record is normal. Both failing means the name does not resolve, and the
 * rejection carries the first error so the job's log says why.
 */
export async function resolveAllAddresses(
  hostname: string,
  options: DnsOptions = {}
): Promise<readonly string[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DNS_TIMEOUT_MS;
  const resolver = new Resolver({ timeout: timeoutMs, tries: 2 });

  const [v4, v6] = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)]);

  const addresses: string[] = [];
  if (v4.status === 'fulfilled') addresses.push(...v4.value);
  if (v6.status === 'fulfilled') addresses.push(...v6.value);

  if (addresses.length === 0) {
    const reason =
      v4.status === 'rejected'
        ? (v4.reason as Error)
        : v6.status === 'rejected'
          ? (v6.reason as Error)
          : new Error('no records');
    throw new Error(`DNS resolution failed for ${hostname}: ${reason.message}`);
  }

  return addresses;
}
