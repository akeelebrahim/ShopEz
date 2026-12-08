// ===========================================
// Letting a JavaScript-rendered page finish
// ===========================================
//
// `domcontentloaded` says the HTML arrived, not that the products exist. A
// client-rendered listing draws after that, an infinite-scroll listing draws
// only as the page is scrolled, and a "load more" listing draws only after a
// click. This waits for each of those, within hard bounds, so the DOM read
// that follows sees the whole listing.
//
// Everything is bounded by steps AND by the whole-job deadline. Clicks are
// limited to selectors the administrator configured: nothing here guesses at
// buttons, accepts terms, or interacts with a login or a challenge.

import type { Page } from 'playwright';
import { SCROLL_STEP_SOURCE, callSource } from './page-scripts.ts';

export interface SettleConfig {
  productSelector: string;
  waitForSelector?: string;
  /** 'auto' scrolls until the listing stops growing. 'off' never scrolls. */
  scroll?: 'auto' | 'off';
  loadMoreSelector?: string;
  maxLoadMoreClicks?: number;
  /** Overlays to close first (consent banners, store pickers). */
  dismissSelectors?: string[];
}

export interface SettleLimits {
  pageTimeoutMs: number;
  /** Absolute epoch ms after which nothing here may keep waiting. */
  deadline: number;
  /** Stop growing the page once this many product containers exist. */
  maxProducts: number;
}

const SCROLL_PHASE_MS = 15_000;
const MAX_SCROLL_STEPS = 40;
const SCROLL_PAUSE_MS = 350;
const DEFAULT_LOAD_MORE_CLICKS = 20;

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls until the predicate is true or the time runs out. */
export async function waitUntil(
  predicate: () => Promise<boolean>,
  timeoutMs: number,
  intervalMs = 250
): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await predicate().catch(() => false)) return true;
    await sleep(intervalMs);
  }
  return predicate().catch(() => false);
}

export async function countProducts(page: Page, selector: string): Promise<number> {
  return page.locator(selector).count().catch(() => 0);
}

interface ScrollState {
  height: number;
  atBottom: boolean;
}

async function scrollThrough(page: Page, config: SettleConfig, limits: SettleLimits): Promise<void> {
  const end = Math.min(limits.deadline, Date.now() + SCROLL_PHASE_MS);
  let lastCount = await countProducts(page, config.productSelector);
  let lastHeight = 0;
  let stable = 0;

  for (let step = 0; step < MAX_SCROLL_STEPS && Date.now() < end; step++) {
    const state = (await page.evaluate(callSource(SCROLL_STEP_SOURCE, config.productSelector)).catch(() => null)) as
      | ScrollState
      | null;
    if (!state || typeof state.height !== 'number') return;

    await sleep(SCROLL_PAUSE_MS);
    const count = await countProducts(page, config.productSelector);
    if (count >= limits.maxProducts) return;

    // Done only when the bottom was reached and neither the page height nor
    // the product count moved for two steps in a row.
    stable = count === lastCount && state.height === lastHeight && state.atBottom ? stable + 1 : 0;
    if (stable >= 2) return;
    lastCount = count;
    lastHeight = state.height;
  }
}

async function clickLoadMore(page: Page, config: SettleConfig, limits: SettleLimits): Promise<boolean> {
  const selector = config.loadMoreSelector;
  if (!selector) return false;
  const maxClicks = Math.max(0, Math.min(config.maxLoadMoreClicks ?? DEFAULT_LOAD_MORE_CLICKS, 100));
  let clicked = false;

  for (let i = 0; i < maxClicks && Date.now() < limits.deadline; i++) {
    const before = await countProducts(page, config.productSelector);
    if (before >= limits.maxProducts) break;

    const button = page.locator(selector).first();
    if (!(await button.isVisible().catch(() => false))) break;
    if (!(await button.isEnabled().catch(() => false))) break;
    if ((await button.getAttribute('aria-disabled', { timeout: 1000 }).catch(() => null)) === 'true') break;

    try {
      await button.scrollIntoViewIfNeeded({ timeout: 2000 });
      await button.click({ timeout: 3000 });
    } catch {
      break;
    }
    clicked = true;

    const grew = await waitUntil(
      async () => (await countProducts(page, config.productSelector)) > before,
      Math.min(6000, Math.max(0, limits.deadline - Date.now()))
    );
    if (!grew) break;
  }
  return clicked;
}

/**
 * Waits for the listing to exist, closes configured overlays, scrolls through
 * lazy content and presses "load more" until the listing stops growing.
 * Returns the number of product containers present at the end.
 */
export async function settlePage(page: Page, config: SettleConfig, limits: SettleLimits): Promise<number> {
  const waitMs = Math.min(limits.pageTimeoutMs, 10_000);

  if (config.waitForSelector) {
    // Same behaviour as before: a page that never renders it is not fatal.
    await page.waitForSelector(config.waitForSelector, { timeout: waitMs }).catch(() => undefined);
  } else {
    await page.waitForSelector(config.productSelector, { state: 'attached', timeout: waitMs }).catch(() => undefined);
  }
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => undefined);

  for (const selector of (config.dismissSelectors ?? []).slice(0, 10)) {
    if (Date.now() >= limits.deadline) break;
    await page.locator(selector).first().click({ timeout: 1500 }).catch(() => undefined);
  }

  if (config.scroll !== 'off') await scrollThrough(page, config, limits);

  if (await clickLoadMore(page, config, limits)) {
    // Newly added rows have lazy images of their own.
    if (config.scroll !== 'off') await scrollThrough(page, config, limits);
  }

  await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => undefined);
  return countProducts(page, config.productSelector);
}
