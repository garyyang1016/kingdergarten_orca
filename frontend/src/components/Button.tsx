import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../utils/format';

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'soft' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  pill?: boolean;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  pill = false,
  className,
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'btn',
        `btn--${variant}`,
        size !== 'md' && `btn--${size}`,
        fullWidth && 'btn--full',
        pill && 'btn--pill',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
