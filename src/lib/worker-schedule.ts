// Mirrors the cron in .github/workflows/scrape.yml ('10 2 * * *', UTC): one
// daily pass to refresh content and look for changes. A refresh requested in
// the admin UI starts the worker directly and does not wait for this.
// Keep the two in sync: this only drives the "next daily run" hint.
const RUN_HOUR_UTC = 2;
const RUN_MINUTE_UTC = 10;

export const WORKER_RUN_INTERVAL_LABEL = 'once a day';

// Fallback when the trigger function is unavailable: "Run workflow" on this
// page starts the same worker by hand.
export const WORKER_WORKFLOW_URL = 'https://github.com/akeelebrahim/ShopEz/actions/workflows/scrape.yml';

export function nextWorkerRun(from: Date = new Date()): Date {
  const today = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), RUN_HOUR_UTC, RUN_MINUTE_UTC);
  const candidate = today > from.getTime() ? today : today + 24 * 60 * 60 * 1000;
  return new Date(candidate);
}

export function formatWorkerRun(date: Date, now: Date = new Date()): string {
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const minutes = Math.max(1, Math.round((date.getTime() - now.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const wait = hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
  return `${time} (in about ${wait})`;
}
