import type { CSSProperties, ReactNode } from 'react';

interface CardProps {
  /** String renders as an <h2>; a node is passed straight through (breadcrumbs, chips). */
  title?: ReactNode;
  /** Right-aligned in the header row — a link, a button, a count. */
  action?: ReactNode;
  children?: ReactNode;
  style?: CSSProperties;
  className?: string;
}

/** The workhorse container. Nearly every screen is a grid of these. */
export function Card({ title, action, children, style, className }: CardProps) {
  return (
    <div className={className ? `card ${className}` : 'card'} style={style}>
      {(title || action) && (
        <div
          className="row"
          style={{ justifyContent: 'space-between', marginBottom: children ? 12 : 0, gap: 10 }}
        >
          {typeof title === 'string' ? <h2>{title}</h2> : title}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

interface KPIProps {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  /** One of the status token names — colours the value only. */
  color?: 'ok' | 'bad' | 'warn' | 'info' | 'purple';
}

/** A stat tile: quiet label, large value, optional muted sub-line. */
export function KPI({ label, value, sub, color }: KPIProps) {
  return (
    <div className="card kpi">
      <div className="lbl">{label}</div>
      <div className="v" style={color ? { color: `var(--${color})` } : undefined}>
        {value}
      </div>
      {sub !== undefined && <div className="sm t2">{sub}</div>}
    </div>
  );
}
