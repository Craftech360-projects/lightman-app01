'use client';

import { useEffect, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import type { VideoLoopConfig } from '@/lib/types';

// ==========================================
// VideoLoopContent - Inner component
// ==========================================

function VideoLoopContent() {
  var { config: appConfig, instanceId, send } = useAppShell();
  var videoConfig = appConfig as VideoLoopConfig;

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'video-loop',
    instanceId: instanceId,
  });

  useEffect(function () {
    setStatus('playing');
    setCurrentContent(videoConfig.videoUrl);
  }, [videoConfig.videoUrl, setStatus, setCurrentContent]);

  var handleError = useCallback(function (error: Error) {
    setStatus('error');
    send('error', { type: 'playback', message: error.message });
  }, [setStatus, send]);

  return (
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
  );
}

// ==========================================
// VideoLoopApp - Exported client component
// ==========================================

interface VideoLoopAppProps {
  instanceId: string;
}

export function VideoLoopApp(props: VideoLoopAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="video-loop"
      enableIdle={false}
    >
      <VideoLoopContent />
    </AppShell>
  );
}
