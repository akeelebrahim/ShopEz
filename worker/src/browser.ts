// ===========================================
// Browser lifecycle for server-side extraction
// ===========================================
//
// Chromium runs HERE, in the worker, never in the frontend. The Vite app has
// no browser automation and no privileged credentials; it only reads what this
// worker has already persisted.

import { chromium, type Browser, type BrowserContext } from 'playwright';

export interface LaunchOptions {
  /**
   * Chromium binary. Defaults to PLAYWRIGHT_CHROMIUM_PATH when set, otherwise
   * to whatever Playwright has downloaded. A deployment that supplies its own
   * Chromium sets the environment variable rather than editing code.
   */
  executablePath?: string;
  /** Extra flags. --no-sandbox is needed in most containers. */
  args?: string[];
}

export async function launchBrowser(options: LaunchOptions = {}): Promise<Browser> {
  const executablePath = options.executablePath ?? process.env.PLAYWRIGHT_CHROMIUM_PATH ?? undefined;

  return chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      // The page is untrusted content. Nothing it does should reach the host.
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      ...(options.args ?? []),
    ],
  });
}

export interface ContextOptions {
  userAgent?: string;
  timezone?: string;
  locale?: string;
  viewport?: { width: number; height: number };
}

/** Identifies the scraper honestly and gives site owners somewhere to look. */
export const DEFAULT_USER_AGENT = 'ShopEzBot/1.0 (+https://github.com/akeelebrahim/ShopEz)';

/**
 * A fresh context per job, so nothing carries between sources: no cookies, no
 * storage, no cache. A context is also where credentials would leak between
 * sites, so it is never reused.
 */
export async function newIsolatedContext(browser: Browser, options: ContextOptions = {}): Promise<BrowserContext> {
  return browser.newContext({
    userAgent: options.userAgent ?? DEFAULT_USER_AGENT,
    locale: options.locale ?? 'en-BH',
    timezoneId: options.timezone ?? 'Asia/Bahrain',
    viewport: options.viewport ?? { width: 1280, height: 900 },
    // No stored state, no service workers that could outlive the page.
    serviceWorkers: 'block',
    javaScriptEnabled: true,
    bypassCSP: false,
    ignoreHTTPSErrors: false,
  });
}
