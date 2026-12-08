import * as React from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { Sparkle } from '@/components/ui/motion';

const art = {
  admin: { src: '/illustrations/hero-admin.png', tile: 'bg-tile-sky' },
  profile: { src: '/illustrations/hero-profile.png', tile: 'bg-tile-lilac' },
  catalogue: { src: '/illustrations/hero-catalogue.png', tile: 'bg-tile-butter' },
  shopper: { src: '/illustrations/hero-shopper.png', tile: 'bg-tile-mint' },
  lists: { src: '/illustrations/empty-list.png', tile: 'bg-tile-mint' },
  notifications: { src: '/illustrations/empty-notifications.png', tile: 'bg-tile-lilac' },
  shared: { src: '/illustrations/shared.png', tile: 'bg-tile-butter' },
  basket: { src: '/illustrations/hero-basket.png', tile: 'bg-tile-peach' },
} as const;

export type PageHeroArt = keyof typeof art;

interface PageHeroProps {
  art: PageHeroArt;
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Rendered above the eyebrow, e.g. a back link. */
  top?: React.ReactNode;
  /** Replaces the illustration side, e.g. an avatar. Illustration is still shown from `sm` up. */
  className?: string;
}

export function PageHero({
  art: artKey,
  title,
  eyebrow,
  description,
  actions,
  top,
  className,
}: PageHeroProps) {
  const picture = art[artKey];

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: [0.2, 0.8, 0.2, 1] }}
      className={cn(
        'relative isolate overflow-hidden rounded-3xl text-foreground',
        picture.tile,
        className,
      )}
    >
      <Sparkle className="absolute left-[46%] top-5 hidden text-foreground/40 sm:block" />
      <Sparkle className="absolute right-6 bottom-6 text-foreground/40" delay={1.1} />

      <div className="relative flex items-center gap-2 p-5 sm:p-7">
        <div className="min-w-0 flex-1">
          {top}
          {eyebrow && (
            <motion.p
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.12, duration: 0.4 }}
              className="text-sm font-medium text-foreground/70"
            >
              {eyebrow}
            </motion.p>
          )}
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.18, duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
            className="mt-1 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl"
          >
            {title}
          </motion.h1>
          {description && (
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.28, duration: 0.45 }}
              className="mt-2 max-w-prose text-sm text-foreground/75"
            >
              {description}
            </motion.p>
          )}
          {actions && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.38, duration: 0.45 }}
              className="mt-4 flex flex-wrap gap-2"
            >
              {actions}
            </motion.div>
          )}
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.85, rotate: -4 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          transition={{ delay: 0.2, type: 'spring', stiffness: 140, damping: 14 }}
          className="hidden w-40 shrink-0 sm:block md:w-52"
          aria-hidden="true"
        >
          <div className="animate-bob">
            <img
              src={picture.src}
              alt=""
              width={1408}
              height={768}
              className="h-auto w-full scale-125"
            />
          </div>
        </motion.div>
      </div>
    </motion.section>
  );
}
