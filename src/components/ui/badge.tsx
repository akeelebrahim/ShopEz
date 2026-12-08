import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary-600 text-white',
        secondary: 'border-transparent bg-muted text-foreground',
        success: 'border-transparent bg-success-100 text-success-700',
        warning: 'border-transparent bg-warning/10 text-warning',
        error: 'border-transparent bg-primary-100 text-primary-700',
        info: 'border-transparent bg-muted text-foreground',
        outline: 'text-foreground',
        purchased: 'border-transparent bg-success-100 text-success-700',
        unavailable: 'border-transparent bg-accent/10 text-accent',
        substituted: 'border-transparent bg-warning/10 text-warning',
        skipped: 'border-transparent bg-muted text-muted-foreground',
        pending: 'border-transparent bg-muted text-muted-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
