import type { CSSProperties } from 'react';
import { statusBadge, statusLabel } from '../../lib/status';

/**
 * Status is encoded by SHAPE as well as colour, so it never depends on hue alone:
 *
 *   online      solid dot          offline      hollow ring
 *   error       dot with halo      unavailable  dashed ring  (parent powered off)
 *   restarting  solid dot
 *
 * Hue carries severity, and offline OUTRANKS error: offline means the screen in
 * front of a visitor is dark, while error means the agent is still up and
 * reporting a fault. So offline is red and error is amber.
 *
 * This inverts the convention the old per-page status maps used (error red,
 * offline grey). That was a deliberate change, not an oversight.
 */
export function StatusDot({ status }: { status: string }) {
  return <span className={`dot ${status}`} title={statusLabel(status)} />;
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`badge ${statusBadge(status)}`}>
      <StatusDot status={status} />
      {statusLabel(status)}
    </span>
  );
}

interface BarProps {
  /** 0-100; clamped. */
  pct: number;
  /** Any CSS colour. Defaults to var(--ok). */
  color?: string;
  style?: CSSProperties;
}

/** A proportion bar. Replaces circular gauges — this system has none. */
export function Bar({ pct, color, style }: BarProps) {
  const w = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return (
    <div className="bar" style={style}>
      <i style={{ width: `${w}%`, background: color ?? 'var(--ok)' }} />
    </div>
  );
}
