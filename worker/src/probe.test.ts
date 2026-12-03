import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { probePage } from './probe.ts';
import type { TargetCheck } from '../../src/lib/scraper/net-guard.ts';

// A fixture shop page, as in the other browser tests: a real Chromium against
// a page we control, so the probe's structure-finding is exercised for real.

let server: Server;
let base: string;
let port: number;

const guardFor = (allowPort: number) => ({
  checkTarget: async (raw: string): Promise<TargetCheck> => {
    const url = new URL(raw);
    if (url.protocol === 'http:' && url.hostname === 'localhost' && Number(url.port) === allowPort) {
      return { ok: true } as TargetCheck;
    }
    return { ok: false, reason: 'blocked-hostname', detail: raw } as TargetCheck;
  },
});

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/shop') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>Fixture Shop</title></head><body>
        <ul>
          ${[['Milk', '0.650'], ['Rice', '2.100'], ['Eggs', '1.250']]
            .map(
              ([n, p]) => `<li class="product card"><a class="plink" href="/p/${n}">
                <img src="/i/${n}.png" alt=""><h3 class="title">${n}</h3></a>
                <span class="price">BHD ${p}</span></li>`
            )
            .join('')}
        </ul>
        <p>Footer text, no price here</p>
      </body></html>`);
      return;
    }
    if (req.url === '/wall') {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><title>Access Denied</title><body>Access Denied</body></html>');
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  base = `http://localhost:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('probePage', () => {
  it('finds the repeating product box and the names inside it', async () => {
    const result = await probePage(`${base}/shop`, { guard: guardFor(port) });
    expect(result.status).toBe(200);
    expect(result.navigationError).toBeNull();

    const page = result.page as {
      title: string;
      groups: { signature: string; count: number; priceSelector: string; linkSelector: string; nameGuess: string }[];
    };
    expect(page.title).toBe('Fixture Shop');
    expect(page.groups[0].signature).toBe('li.product.card');
    expect(page.groups[0].count).toBe(3);
    expect(page.groups[0].priceSelector).toBe('span.price');
    expect(page.groups[0].linkSelector).toBe('a.plink');
    expect(page.groups[0].nameGuess).toBe('h3.title');
  });

  it('reports a refused page by its status instead of pretending it was empty', async () => {
    const result = await probePage(`${base}/wall`, { guard: guardFor(port) });
    expect(result.status).toBe(403);
    const page = result.page as { wallHint: boolean; groups: unknown[] };
    expect(page.wallHint).toBe(true);
    expect(page.groups).toEqual([]);
  });

  it('reports a navigation the guard refuses as an error, not as a result', async () => {
    const result = await probePage('http://localhost:9/', { guard: guardFor(port) });
    expect(result.navigationError).not.toBeNull();
    expect(result.page).toBeNull();
  });

  it('refuses plain http in production, where no test guard is supplied', async () => {
    await expect(probePage('http://example.com/')).rejects.toThrow(/https/);
  });
});
