import clsx from 'clsx';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  /** Two real sizes exist: default (34px) and sm (27px). md and lg both map to default. */
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  children: React.ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  children,
  className,
  disabled,
  style,
  ...props
}: ButtonProps) {
  const sm = size === 'sm';
  return (
    <button
      className={clsx('btn', variant === 'primary' && 'primary', variant === 'danger' && 'danger', sm && 'sm', className)}
      disabled={disabled || loading}
      style={variant === 'ghost' ? { border: 'none', background: 'transparent', ...style } : style}
      {...props}
    >
      {loading && (
        <span
          className="spin"
          style={{
            width: sm ? 11 : 14,
            height: sm ? 11 : 14,
            // .spin hardcodes border-top-color: var(--text), which is invisible
            // on a solid primary button. Flip it to the invert pair there.
            borderTopColor: variant === 'primary' ? 'var(--invert-text)' : 'var(--text)',
          }}
        />
      )}
      {children}
    </button>
  );
}
