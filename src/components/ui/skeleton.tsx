import * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn('skeleton rounded-lg', className)} {...props} />;
}

/** A card-shaped placeholder: thumbnail, two text lines and a trailing pill. */
function SkeletonCard() {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4">
      <Skeleton className="h-12 w-12 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1 space-y-2.5">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
      <Skeleton className="hidden h-7 w-16 rounded-full sm:block" />
    </div>
  );
}

/**
 * Shimmering placeholder rows shown while a list loads. Rows fade in one after
 * another so the skeleton itself has a little life. `label` is read to screen
 * readers in place of the visual placeholder.
 */
export function ListSkeleton({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="animate-fade-in" style={{ animationDelay: `${i * 90}ms`, animationFillMode: 'both' }}>
          <SkeletonCard />
        </div>
      ))}
    </div>
  );
}
