import * as React from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

const illustrations = {
  list: { src: '/illustrations/empty-list.png', tile: 'bg-tile-mint' },
  notifications: { src: '/illustrations/empty-notifications.png', tile: 'bg-tile-lilac' },
  search: { src: '/illustrations/empty-search.png', tile: 'bg-tile-sky' },
  shared: { src: '/illustrations/shared.png', tile: 'bg-tile-butter' },
  basket: { src: '/illustrations/hero-basket.png', tile: 'bg-tile-peach' },
  cart: { src: '/illustrations/auth-cart.png', tile: 'bg-tile-peach' },
} as const;

export type EmptyIllustration = keyof typeof illustrations;

interface EmptyStateProps {
  illustration: EmptyIllustration;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ illustration, title, description, action, className }: EmptyStateProps) {
  const art = illustrations[illustration];
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
      className={cn('flex flex-col items-center text-center gap-4 py-6 px-4', className)}
    >
      <div className={cn('w-full max-w-xs overflow-hidden rounded-3xl', art.tile)}>
        <div className="animate-bob">
          <img
            src={art.src}
            alt=""
            width={1408}
            height={768}
            loading="lazy"
            className="w-full h-auto scale-125"
          />
        </div>
      </div>
      <div className="max-w-sm">
        <h3 className="font-display text-xl font-bold text-foreground">{title}</h3>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </motion.div>
  );
}
