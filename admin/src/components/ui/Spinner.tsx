import clsx from 'clsx';

interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** When given, renders the canonical centred "Loading…" block instead of a bare ring. */
  label?: string;
}

const PX: Record<NonNullable<SpinnerProps['size']>, number> = { sm: 11, md: 16, lg: 22 };

export function Spinner({ size = 'md', className, label }: SpinnerProps) {
  const ring = <span className={clsx('spin', className)} style={{ width: PX[size], height: PX[size] }} />;

  if (label === undefined) return ring;

  return (
    <div className="row" style={{ justifyContent: 'center', gap: 10, padding: 40, color: 'var(--text-2)' }}>
      {ring}
      <span className="sm">{label}</span>
    </div>
  );
}
