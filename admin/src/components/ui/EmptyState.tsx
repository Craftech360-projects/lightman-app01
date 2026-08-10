import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="card" style={{ padding: '42px 16px', textAlign: 'center', color: 'var(--text-2)' }}>
      <Icon style={{ width: 20, height: 20, margin: '0 auto 10px' }} />
      <div style={{ fontWeight: 500, color: 'var(--text-3)' }}>{title}</div>
      <div className="sm" style={{ marginTop: 4 }}>{description}</div>
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

/** Alias kept so both spellings resolve while pages are converted. */
export { EmptyState as Empty };
