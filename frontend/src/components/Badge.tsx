import type { ReactNode } from 'react';
import { cn } from '../utils/format';

export type BadgeTone =
  | 'primary'
  | 'solid-primary'
  | 'success'
  | 'warning'
  | 'honey'
  | 'accent'
  | 'danger'
  | 'info'
  | 'neutral';

interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

export function Badge({ tone = 'neutral', className, children }: BadgeProps) {
  return <span className={cn('badge', `badge--${tone}`, className)}>{children}</span>;
}
