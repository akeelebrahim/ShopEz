import React from 'react';

export interface AsyncState<T> {
  data: T | undefined;
  loading: boolean;
  /** The failure's own message, unsoftened. A refusal needs to be readable. */
  error: string | null;
  /** Runs the work again. Used after a write, and by a Retry button. */
  reload: () => void;
}

/**
 * Loads something once, and again on demand.
 *
 * Small on purpose. The reason it exists at all is the last-write guard: a
 * screen that reloads after every change can have two loads in flight, and
 * without the guard the slower one wins and shows stale data. Each of the
 * list screens does exactly that, which is why this is shared rather than
 * repeated six times.
 *
 * `loading` stays false on a reload, so the screen keeps showing what it has
 * instead of flashing a spinner after every small change.
 */
export function useAsync<T>(work: () => Promise<T>, deps: React.DependencyList): AsyncState<T> {
  const [data, setData] = React.useState<T | undefined>(undefined);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);

  // Identifies the most recent run. An older run that finishes later is
  // discarded rather than overwriting a newer result.
  const latest = React.useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = React.useCallback(work, deps);

  React.useEffect(() => {
    const mine = ++latest.current;
    let cancelled = false;

    void (async () => {
      try {
        const result = await run();
        if (cancelled || mine !== latest.current) return;
        setData(result);
        setError(null);
      } catch (e) {
        if (cancelled || mine !== latest.current) return;
        setError((e as Error).message);
      } finally {
        if (!cancelled && mine === latest.current) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [run, nonce]);

  const reload = React.useCallback(() => setNonce((n) => n + 1), []);

  return { data, loading, error, reload };
}
