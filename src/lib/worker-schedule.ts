// Mirrors the cron in .github/workflows/scrape.yml ('10 2,8,14,20 * * *', UTC).
// Keep the two in sync: this only drives the "next worker run" hint in the admin UI.
const RUN_HOURS_UTC = [2, 8, 14, 20] as const;
const RUN_MINUTE_UTC = 10;

export const WORKER_RUN_INTERVAL_LABEL = 'every 6 hours';

export function nextWorkerRun(from: Date = new Date()): Date {
  for (let dayOffset = 0; dayOffset <= 1; dayOffset++) {
    for (const hour of RUN_HOURS_UTC) {
      const candidate = new Date(
        Date.UTC(
          from.getUTCFullYear(),
          from.getUTCMonth(),
          from.getUTCDate() + dayOffset,
          hour,
          RUN_MINUTE_UTC,
        ),
      );
      if (candidate.getTime() > from.getTime()) return candidate;
    }
  }
  return new Date(from.getTime() + 6 * 60 * 60 * 1000);
}

export function formatWorkerRun(date: Date, now: Date = new Date()): string {
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const minutes = Math.max(1, Math.round((date.getTime() - now.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const wait = hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
  return `${time} (in about ${wait})`;
}
