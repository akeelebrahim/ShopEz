// ===========================================
// Look at a shop page the way the worker would
// ===========================================
//
// Writing extraction rules needs the page's real structure: which element
// repeats once per product, and what it is called. A person can find that with
// browser developer tools; this does it without them, from the same place the
// worker runs, so the answer is what the worker will actually see, JavaScript
// rendering, bot walls and all.
//
//   node --experimental-strip-types worker/src/probe.ts <https-url>
//
// It loads ONE page through the same guard, isolated context and honest
// user agent as an extraction run, and prints a bounded summary. It writes
// nothing to the database and needs no credentials.
//
// The page is untrusted content. The summary is printed for a person to read
// and is never executed, never fed to a model as instructions, and every piece
// of it is truncated. Treat what it prints as data.

import { launchBrowser, newIsolatedContext } from './browser.ts';
import { defaultGuard, installRequestGuard } from './extract.ts';
import { SCROLL_STEP_SOURCE, callSource } from './page-scripts.ts';

/**
 * Runs inside the page. Source text rather than a function, so the worker's
 * tsconfig (which deliberately has no DOM lib) does not need to know the DOM.
 * Returns one JSON string and touches nothing.
 *
 * It looks for an element that holds a price-shaped string, climbs to the
 * smallest ancestor that also holds a link and an image (that is the "product
 * box"), and groups the boxes by tag and class names. A real listing yields one
 * group with many members.
 */
const PROBE_SOURCE = `(() => {
  const PRICE = /(?:BHD|BD|د\\.ب)\\s*\\d+(?:[.,]\\d{1,3})?|\\d+(?:[.,]\\d{1,3})?\\s*(?:BHD|BD)\\b/i;
  const clip = (s, n) => String(s).replace(/\\s+/g, ' ').trim().slice(0, n);
  const sig = (el) => {
    const cls = (el.getAttribute('class') || '').split(/\\s+/).filter(Boolean).slice(0, 3).join('.');
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };

  const priced = [];
  for (const el of document.querySelectorAll('body *')) {
    // Only a small element counts as "the price": one with at most two
    // descendants, such as <span>BHD</span><span>0.650</span>. A whole product
    // box also CONTAINS a price in its text, but it is the thing we are trying
    // to find, not the price inside it.
    if (el.querySelectorAll('*').length > 2) continue;
    const own = clip(el.textContent || '', 80);
    if (own && PRICE.test(own)) priced.push(el);
    if (priced.length > 600) break;
  }

  const groups = new Map();
  for (const el of priced) {
    let box = el;
    for (let i = 0; i < 8 && box.parentElement; i++) {
      box = box.parentElement;
      if (box.querySelector('a[href]') && box.querySelector('img')) break;
    }
    if (!box.querySelector('a[href]')) continue;
    const key = sig(box);
    const entry = groups.get(key) || { signature: key, count: 0, sample: '', priceSelector: sig(el), linkSelector: '', nameGuess: '' };
    entry.count += 1;
    if (!entry.sample) {
      const html = box.outerHTML.replace(/<script[\\s\\S]*?<\\/script>/gi, '').replace(/<style[\\s\\S]*?<\\/style>/gi, '');
      entry.sample = clip(html, 900);
      const a = box.querySelector('a[href]');
      entry.linkSelector = a ? sig(a) : '';
      const h = box.querySelector('h1,h2,h3,h4,h5,[class*="name"],[class*="title"]');
      entry.nameGuess = h ? sig(h) : '';
    }
    groups.set(key, entry);
  }

  const text = clip(document.body ? document.body.innerText : '', 4000);
  return JSON.stringify({
    title: clip(document.title, 120),
    textLength: document.body ? document.body.innerText.length : 0,
    pricedElements: priced.length,
    linksWithPaths: document.querySelectorAll('a[href]').length,
    images: document.querySelectorAll('img').length,
    structured: {
      jsonLdBlocks: document.querySelectorAll('script[type="application/ld+json"]').length,
      nextData: !!document.getElementById('__NEXT_DATA__'),
      jsonScripts: document.querySelectorAll('script[type="application/json"]').length,
    },
    lazyImages: document.querySelectorAll('img[data-src], img[data-lazy-src], img[data-original], img[data-srcset]').length,
    shadowHosts: [...document.querySelectorAll('*')].filter((e) => e.shadowRoot).length,
    loadMoreHint: [...document.querySelectorAll('button, a')].some((e) => /load more|show more|view more|تحميل المزيد|عرض المزيد/i.test(e.textContent || '')),
    wallHint: /access denied|captcha|verify you are|unusual traffic|are you a robot|cloudflare|akamai/i.test(text),
    groups: [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 5),
    textStart: clip(text, 300),
  });
})()`;

export interface ProbeResult {
  url: string;
  finalUrl: string;
  status: number | null;
  navigationError: string | null;
  blockedRequests: string[];
  page: unknown;
}

export interface ProbeOptions {
  /** Replaced in tests, as in extraction. Production uses the real guard. */
  guard?: { checkTarget: (url: string) => Promise<import('../../src/lib/scraper/net-guard.ts').TargetCheck> };
}

export async function probePage(url: string, options: ProbeOptions = {}): Promise<ProbeResult> {
  const parsed = new URL(url);
  // http is allowed only when a test supplies its own guard for a local fixture.
  if (parsed.protocol !== 'https:' && !options.guard) {
    throw new Error('The probe only loads https:// pages');
  }

  const browser = await launchBrowser();
  const blocked: string[] = [];
  try {
    const context = await newIsolatedContext(browser);
    await installRequestGuard(context, options.guard ?? defaultGuard(), blocked);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);

    let status: number | null = null;
    let navigationError: string | null = null;
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
      status = response ? response.status() : null;
      // Give a client-rendered listing time to draw. A fixed, bounded wait:
      // the probe is a diagnostic, not a crawler.
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      // A few bounded scroll steps, so lazy listings and lazy images show up
      // in the summary the way they would during a real run.
      for (let i = 0; i < 4; i++) {
        await page.evaluate(callSource(SCROLL_STEP_SOURCE, '')).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    } catch (error) {
      navigationError = (error as Error).message.split('\n')[0].slice(0, 300);
    }

    let summary: unknown = null;
    if (!navigationError) {
      const raw = (await page.evaluate(PROBE_SOURCE)) as string;
      summary = JSON.parse(raw);
    }
    return {
      url,
      finalUrl: page.url(),
      status,
      navigationError,
      blockedRequests: blocked.slice(0, 10),
      page: summary,
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
}

if (process.argv[1]?.endsWith('probe.ts')) {
  const target = process.argv[2];
  if (!target) {
    console.error('usage: node --experimental-strip-types worker/src/probe.ts <https-url>');
    process.exit(2);
  }
  probePage(target)
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((error: unknown) => {
      console.error(`[probe] ${(error as Error).message}`);
      process.exit(1);
    });
}
