import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { Button } from '../ui/Button';
import type { HilightHolder } from '../../lib/types';

interface Props {
  holder: HilightHolder;
  onForceRelease?: () => void;
  releasing?: boolean;
  /** Compact banner for the device list vs. the full blocking card. */
  variant?: 'card' | 'banner';
}

function formatIdle(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/**
 * Names the holder of the one server-wide session.
 *
 * This is what stops two admins racing each other: whoever gets refused can see
 * exactly who has it, how long they have been idle, and when it will free
 * itself — rather than a bare "409 conflict".
 */
export function SessionBusyCard({ holder, onForceRelease, releasing, variant = 'card' }: Props) {
  const staleIn = holder.stale_after_seconds;
  const banner = variant === 'banner';

  return (
    <div
      className="card"
      style={{
        display: 'flex',
        alignItems: banner ? 'center' : 'flex-start',
        gap: 14,
        flexDirection: banner ? 'row' : 'column',
        maxWidth: banner ? undefined : 520,
      }}
    >
      <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
        <Lock size={16} style={{ marginTop: 2, flexShrink: 0 }} />
        <div>
          <div style={{ fontWeight: 600, marginBottom: 2 }}>
            {holder.is_self ? 'You have a remote session open' : 'Remote is in use'}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.5 }}>
            {holder.is_self ? 'Your session' : `${holder.user_name} (${holder.user_email})`} is
            connected to <strong>{holder.device_name}</strong>.
            {' '}Only one session can run at a time across the whole site.
            <br />
            Idle {formatIdle(holder.seconds_idle)} · frees itself in {formatIdle(staleIn)}.
          </div>
        </div>
      </div>

      <div className="row" style={{ gap: 8, marginLeft: banner ? 'auto' : 0 }}>
        <Link to={`/devices/${holder.device_id}/hilight`}>
          <Button variant="secondary" size="sm">
            Go to session
          </Button>
        </Link>
        {onForceRelease && (
          <Button
            variant="danger"
            size="sm"
            onClick={onForceRelease}
            loading={releasing}
            // Below super_admin the server refuses until the holder has been
            // idle a minute, so don't offer a button that will bounce.
            disabled={!holder.can_force_release}
            title={
              holder.can_force_release
                ? 'End the other session'
                : 'Available once the holder has been idle for 60s'
            }
          >
            {holder.is_self ? 'End my session' : 'Force end'}
          </Button>
        )}
      </div>
    </div>
  );
}
