'use client';

import { useEffect, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import type { VideoLoopIdleConfig } from '@/lib/types';

// ==========================================
// VideoLoopIdleContent - Inner component
// ==========================================

function VideoLoopIdleContent() {
  var appShell = useAppShell();
  var videoConfig = appShell.config as VideoLoopIdleConfig;

  var idle = useIdleTimer({
    enabled: true,
    schedule: videoConfig.schedule,
    hasContent: Boolean(videoConfig.videoUrl),
  });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'video-loop-idle',
    instanceId: appShell.instanceId,
  });

  // Update heartbeat status based on idle state
  useEffect(function () {
    if (idle.isIdle) {
      setStatus('idle');
    } else {
      setStatus('playing');
      setCurrentContent(videoConfig.videoUrl);
    }
  }, [idle.isIdle, videoConfig.videoUrl, setStatus, setCurrentContent]);

  // Listen for WebSocket idle command via AppShell
  // When AppShell sets isIdle true (from command:idle), sync with useIdleTimer
  useEffect(function () {
    if (appShell.isIdle) {
      idle.deactivate('command');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  // When AppShell says not idle (activate command), activate our timer too
  useEffect(function () {
    if (!appShell.isIdle && idle.isIdle && idle.idleReason === 'command') {
      idle.activate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  var handleError = useCallback(function (error: Error) {
    setStatus('error');
    appShell.send('error', { type: 'playback', message: error.message });
  }, [setStatus, appShell]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <VideoPlayer
        src={videoConfig.videoUrl}
        muted={videoConfig.muted !== undefined ? videoConfig.muted : true}
        volume={videoConfig.volume !== undefined ? videoConfig.volume : 0}
        fit={videoConfig.fit || 'cover'}
        backgroundColor={videoConfig.backgroundColor || '#000'}
        loop={true}
        autoPlay={true}
        onError={handleError}
      />
      {videoConfig.idle && (
        <IdleScreen
          isIdle={idle.isIdle}
          idle={videoConfig.idle}
        />
      )}
    </div>
  );
}

// ==========================================
// VideoLoopIdleApp - Exported client component
// ==========================================

interface VideoLoopIdleAppProps {
  instanceId: string;
}

export function VideoLoopIdleApp(props: VideoLoopIdleAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="video-loop-idle"
      enableIdle={true}
    >
      <VideoLoopIdleContent />
    </AppShell>
  );
}
