import { describe, expect, it } from 'vitest';
import { formatWorkerRun, nextWorkerRun } from './worker-schedule';

describe('nextWorkerRun', () => {
  it('returns the next slot later the same day', () => {
    const next = nextWorkerRun(new Date('2026-12-08T03:29:00Z'));
    expect(next.toISOString()).toBe('2026-12-08T08:10:00.000Z');
  });

  it('rolls over to the next day after the last slot', () => {
    const next = nextWorkerRun(new Date('2026-12-08T21:00:00Z'));
    expect(next.toISOString()).toBe('2026-12-09T02:10:00.000Z');
  });

  it('skips a slot that is exactly now', () => {
    const next = nextWorkerRun(new Date('2026-12-08T08:10:00Z'));
    expect(next.toISOString()).toBe('2026-12-08T14:10:00.000Z');
  });
});

describe('formatWorkerRun', () => {
  it('describes the wait in hours and minutes', () => {
    const now = new Date('2026-12-08T03:29:00Z');
    expect(formatWorkerRun(nextWorkerRun(now), now)).toContain('in about 4h 41m');
  });
});
