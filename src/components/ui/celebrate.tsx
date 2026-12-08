import { useEffect } from 'react';
import confetti from 'canvas-confetti';

const COLORS = ['#e8421a', '#ffb4a0', '#ffd666', '#9ee0b8', '#9cc7ff'];

export function celebrate() {
  if (typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const burst = (originX: number, angle: number) =>
    confetti({
      particleCount: 60,
      angle,
      spread: 65,
      startVelocity: 48,
      origin: { x: originX, y: 0.75 },
      colors: COLORS,
      disableForReducedMotion: true,
    });

  burst(0.1, 60);
  burst(0.9, 120);
}

/** Fires one celebration when it mounts. Render it only while the celebratory state is true. */
export function Celebrate() {
  useEffect(() => {
    celebrate();
  }, []);
  return null;
}
