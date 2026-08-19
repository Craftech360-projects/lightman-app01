import { Keyboard, Maximize2, PowerOff, RefreshCw } from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import type { SessionInfo, SessionStats, SessionPhase } from '../../hooks/useHilightSession';

interface Props {
  deviceName: string;
  phase: SessionPhase;
  info: SessionInfo | null;
  stats: SessionStats;
  screens: Array<{ index: number; label: string; available: boolean }>;
  onScreenChange: (index: number) => void;
  onFullscreen: () => void;
  onKeyframe: () => void;
  onDisconnect: () => void;
  keyboardCaptured: boolean;
}

const THROTTLE_LABEL = ['full', 'reduced', 'low', 'minimal'];

export function HilightToolbar({
  deviceName,
  phase,
  info,
  stats,
  screens,
  onScreenChange,
  onFullscreen,
  onKeyframe,
  onDisconnect,
  keyboardCaptured,
}: Props) {
  const live = phase === 'live';

  return (
    <div
      className="row"
      style={{
        gap: 10,
        padding: '8px 12px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface)',
        flexWrap: 'wrap',
      }}
    >
      {/* Deliberately not a link back to the device. A stray click on it would
          drop the fleet-wide session lock mid-diagnosis; End is the one way
          out, and it releases the lock on purpose. */}
      <span style={{ fontWeight: 600 }}>{deviceName}</span>

      <Badge variant={live ? 'success' : phase === 'error' ? 'danger' : 'neutral'}>
        {live ? 'live' : phase}
      </Badge>

      {/* Desktop capture is the only mode this page asks for, so a 'cdp' badge
          means the agent could not start the helper and fell back — say so
          rather than presenting it as an equal choice. */}
      {info && info.mode !== 'desktop' && (
        <Badge variant="warning">Chrome view (desktop capture unavailable)</Badge>
      )}

      {screens.length > 1 && (
        <select
          className="input"
          style={{ width: 'auto' }}
          value={info?.screenIndex ?? 0}
          onChange={(e) => onScreenChange(Number(e.target.value))}
          disabled={!live}
          title="Switch monitor"
        >
          {screens.map((s) => (
            <option key={s.index} value={s.index} disabled={!s.available}>
              {s.label}
              {s.available ? '' : ' (unreachable)'}
            </option>
          ))}
        </select>
      )}

      <Button variant="secondary" size="sm" onClick={onKeyframe} disabled={!live} title="Refresh the image">
        <RefreshCw size={13} />
      </Button>

      <Button variant="secondary" size="sm" onClick={onFullscreen} disabled={!live} title="Fullscreen">
        <Maximize2 size={13} />
      </Button>

      <div
        className="row"
        style={{ gap: 12, marginLeft: 'auto', fontSize: 12, color: 'var(--text-2)' }}
      >
        {keyboardCaptured && (
          <span className="row" style={{ gap: 4 }} title="System shortcuts are being sent to the kiosk">
            <Keyboard size={13} /> captured
          </span>
        )}
        {live && (
          <>
            <span>{stats.fps} fps</span>
            <span>{stats.kbps > 1000 ? `${(stats.kbps / 1000).toFixed(1)} Mbps` : `${stats.kbps} kbps`}</span>
            {stats.throttleLevel > 0 && (
              <Badge variant="warning">{THROTTLE_LABEL[stats.throttleLevel] || 'throttled'}</Badge>
            )}
          </>
        )}
        <Button variant="danger" size="sm" onClick={onDisconnect}>
          <PowerOff size={13} /> End
        </Button>
      </div>
    </div>
  );
}
