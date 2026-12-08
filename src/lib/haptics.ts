const PATTERNS = {
  /** A light tick, for crossing a threshold. */
  tick: 8,
  /** A firm double pulse, for a decision that was recorded. */
  success: [14, 40, 22],
  /** A single softer pulse, for a decision that was set aside. */
  soft: 12,
} as const;

export type HapticKind = keyof typeof PATTERNS;

/**
 * Vibrates the device where the browser supports it (most Android browsers).
 * iOS Safari has no Vibration API, so this quietly does nothing there. Skipped
 * when the user prefers reduced motion.
 */
export function haptic(kind: HapticKind) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  navigator.vibrate(PATTERNS[kind] as number | number[]);
}
