import { useState } from 'react';

interface Props {
  onChange: (patch: { fps?: number; quality?: number; maxWidth?: number }) => void;
  disabled: boolean;
  /** 0 = full; the relay raises this on its own when the link can't keep up. */
  throttleLevel: number;
}

const PRESETS = [
  { key: 'smooth', label: 'Smooth', hint: 'Higher frame rate, softer image', fps: 15, quality: 45, maxWidth: 1280 },
  { key: 'balanced', label: 'Balanced', hint: 'The default', fps: 12, quality: 60, maxWidth: 1600 },
  { key: 'sharp', label: 'Sharp', hint: 'Readable text, fewer frames', fps: 6, quality: 80, maxWidth: 1920 },
] as const;

/**
 * Manual quality control.
 *
 * The relay already steps quality down automatically under backpressure, so
 * this exists for the opposite case: deliberately trading frame rate for a
 * sharp enough image to read small text on an exhibit — something no automatic
 * policy can infer.
 */
export function QualityPanel({ onChange, disabled, throttleLevel }: Props) {
  const [preset, setPreset] = useState<string>('balanced');

  return (
    <div className="card" style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontWeight: 600, fontSize: 13 }}>Quality</div>

      <div className="row" style={{ gap: 4 }}>
        {PRESETS.map((p) => (
          <button
            key={p.key}
            className={`btn sm${preset === p.key ? ' primary' : ''}`}
            disabled={disabled}
            title={p.hint}
            onClick={() => {
              setPreset(p.key);
              onChange({ fps: p.fps, quality: p.quality, maxWidth: p.maxWidth });
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      {throttleLevel > 0 && (
        <div style={{ fontSize: 11, color: 'var(--warn)', lineHeight: 1.5 }}>
          The link can't keep up, so the stream is running below your setting. It will step back
          up on its own once the connection recovers.
        </div>
      )}
    </div>
  );
}
