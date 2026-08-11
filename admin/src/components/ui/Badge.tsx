import clsx from 'clsx';

interface BadgeProps {
  variant: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'unavailable' | 'purple';
  children: React.ReactNode;
  className?: string;
}

const VARIANT: Record<BadgeProps['variant'], string> = {
  success: 'ok',
  warning: 'warn',
  danger: 'bad',
  info: 'info',
  neutral: 'muted',
  unavailable: 'muted',
  purple: 'pur',
};

export function Badge({ variant, children, className }: BadgeProps) {
  return <span className={clsx('badge', VARIANT[variant], className)}>{children}</span>;
}
