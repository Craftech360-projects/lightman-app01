import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';

/* ── Switch ─────────────────────────────────────────────────────────────── */

interface SwitchProps {
  on: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
  /** 'lg' is the config-row variant: bigger, and inverts to solid instead of green. */
  size?: 'md' | 'lg';
}

export function Switch({ on, onChange, disabled, label, size = 'md' }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`switch${on ? ' on' : ''}${size === 'lg' ? ' lg' : ''}`}
      style={disabled ? { opacity: 0.45, cursor: 'default' } : undefined}
    />
  );
}

/* ── Chip ───────────────────────────────────────────────────────────────── */

interface ChipProps {
  on?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/** Filter / toggle pill. The chosen one inverts to solid. */
export function Chip({ on, onClick, disabled, children, className, style }: ChipProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`chip${on ? ' on' : ''}${className ? ` ${className}` : ''}`}
      style={style}
    >
      {children}
    </button>
  );
}

/* ── SearchInput ────────────────────────────────────────────────────────── */

interface SearchInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  style?: CSSProperties;
}

/**
 * No clear-X by design. Pages that need one put a `.btn.sm` Clear beside it,
 * so the affordance sits with the other filter controls rather than inside
 * the field where it competes with the text.
 */
export function SearchInput({ value, onChange, placeholder = 'Search…', style }: SearchInputProps) {
  return (
    <div className="row" style={{ position: 'relative', ...style }}>
      <Search
        style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-2)', pointerEvents: 'none' }}
      />
      <input
        className="input"
        style={{ paddingLeft: 32 }}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/* ── Field ──────────────────────────────────────────────────────────────── */

/** Label above control. The one form-field wrapper for the whole admin. */
export function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="sm t3" style={{ display: 'block' }}>
      {label}
      <div style={{ marginTop: 4 }}>{children}</div>
    </label>
  );
}

/* ── Tabs ───────────────────────────────────────────────────────────────── */

interface TabsProps<T extends string> {
  tabs: Array<{ key: T; label: ReactNode }>;
  active: T;
  onChange: (key: T) => void;
}

/** Underline tab bar. Replaces the segmented-box tab bars retyped per page. */
export function Tabs<T extends string>({ tabs, active, onChange }: TabsProps<T>) {
  return (
    <div className="row" style={{ gap: 0, borderBottom: '1px solid var(--border)' }}>
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            style={{
              background: 'none',
              border: 'none',
              borderBottom: on ? '2px solid var(--text)' : '2px solid transparent',
              color: on ? 'var(--text)' : 'var(--text-2)',
              fontWeight: on ? 600 : 400,
              padding: '8px 14px',
              cursor: 'pointer',
              marginBottom: -1,
              transition: 'color 120ms var(--ease)',
            }}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/* ── Breadcrumbs ────────────────────────────────────────────────────────── */

export function Breadcrumbs({ items }: { items: Array<{ label: string; to?: string }> }) {
  return (
    <nav aria-label="Breadcrumb" className="row sm" style={{ gap: 6, color: 'var(--text-2)' }}>
      {items.map((it, i) => {
        const last = i === items.length - 1;
        return (
          <span key={`${it.label}-${i}`} className="row" style={{ gap: 6 }}>
            {it.to && !last ? (
              <Link to={it.to} style={{ color: 'var(--info)' }}>
                {it.label}
              </Link>
            ) : (
              <span style={last ? { color: 'var(--text)', fontWeight: 500 } : undefined}>{it.label}</span>
            )}
            {!last && <span aria-hidden>›</span>}
          </span>
        );
      })}
    </nav>
  );
}

/* ── TableCard ──────────────────────────────────────────────────────────── */

/**
 * A zero-padding card wrapping a `.tbl`, scrolling horizontally rather than
 * squashing. This markup was independently retyped in 8 files before.
 */
export function TableCard({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto', ...style }}>
      <table className="tbl">{children}</table>
    </div>
  );
}
