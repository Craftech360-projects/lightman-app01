import { useEffect, useMemo, useState } from 'react';
import { config } from '@/lib/config';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import type { UnityWebglConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface UnityWebglTemplateProps {
  config: UnityWebglConfig;
  instanceId: string;
}

// ==========================================
// UnityWebglTemplate
// ==========================================
//
// Milestone 1 — hosting/delivery only.
//
// The CMS hosts the WebGL build under builds/<buildId>/ and serves it at
// /builds/<buildId>/. This template renders that build's index.html inside a
// fullscreen iframe. The build runs exactly as it would standalone; we only add
// CMS coordinates as query params (?cms=, ?deviceId=) so a fetch-enabled build
// can pull its content at runtime. Builds with baked-in assets ignore them.

function UnityWebglTemplate(props: UnityWebglTemplateProps) {
  const cfg = props.config;
  const env = config();

  const [loaded, setLoaded] = useState(false);

  const { setStatus } = useHeartbeat({
    deviceId: env.deviceId,
    templateType: 'unity-webgl',
    instanceId: props.instanceId,
  });

  // Content endpoint the build fetches at runtime. Defaults to this app's
  // server-bound content feed (props.instanceId is the app id); an explicit
  // contentUrl in config overrides it.
  const contentUrl = cfg.contentUrl
    || (props.instanceId ? `${env.apiUrl}/apps/${props.instanceId}/webgl-content` : '');

  const src = useMemo(() => {
    const base = (cfg.buildBaseUrl || '/builds').replace(/\/+$/, '');
    const entry = cfg.entryFile || 'index.html';
    const buildId = encodeURIComponent(cfg.buildId || '');
    const url = new URL(`${base}/${buildId}/${entry}`, window.location.origin);
    // Forward CMS coordinates so a fetch-enabled build can locate its content.
    if (env.deviceId) url.searchParams.set('deviceId', env.deviceId);
    if (contentUrl) url.searchParams.set('cms', contentUrl);
    return url.toString();
  }, [cfg.buildBaseUrl, cfg.entryFile, cfg.buildId, contentUrl, env.deviceId]);

  useEffect(() => {
    setStatus(loaded ? 'playing' : 'loading');
  }, [loaded, setStatus]);

  if (!cfg.buildId) {
    setStatus('error');
    return (
      <div style={fillStyle(cfg.backgroundColor)}>
        <div style={messageStyle}>No buildId configured for this Unity WebGL app.</div>
      </div>
    );
  }

  return (
    <div style={fillStyle(cfg.backgroundColor)}>
      <iframe
        title={cfg.name || cfg.buildId}
        src={src}
        onLoad={() => setLoaded(true)}
        allow="fullscreen; autoplay; xr-spatial-tracking; gamepad; accelerometer; gyroscope"
        allowFullScreen
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
          display: 'block',
        }}
      />
    </div>
  );
}

// ==========================================
// Styles
// ==========================================

function fillStyle(backgroundColor?: string): React.CSSProperties {
  return {
    position: 'fixed',
    inset: 0,
    width: '100vw',
    height: '100vh',
    overflow: 'hidden',
    background: backgroundColor || '#000000',
  };
}

const messageStyle: React.CSSProperties = {
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  color: '#ffffff',
  fontFamily: 'system-ui, sans-serif',
  fontSize: '1.25rem',
  textAlign: 'center',
  padding: '2rem',
};

export { UnityWebglTemplate };
export type { UnityWebglTemplateProps };
