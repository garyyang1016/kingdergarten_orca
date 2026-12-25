import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../utils/format';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  warm?: boolean;
  interactive?: boolean;
  paddedLg?: boolean;
  children: ReactNode;
}

export function Card({ warm, interactive, paddedLg, className, children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        'card',
        warm && 'card--warm',
        interactive && 'card--interactive',
        paddedLg && 'card--padded-lg',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
