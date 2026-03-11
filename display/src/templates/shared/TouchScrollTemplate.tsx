import { useEffect, useState, useCallback } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { TouchScroller } from '@/components/interactive/TouchScroller';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { fetchWithTimeout } from '@/lib/api';
import { config } from '@/lib/config';
import type { TouchScrollConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface ScrollSection {
  id: string;
  type: 'text' | 'image' | 'video' | 'heading';
  content: string;
  caption?: string;
  style?: Record<string, string>;
}

interface TouchScrollTemplateProps {
  config: TouchScrollConfig;
  instanceId: string;
}

// ==========================================
// TouchScrollTemplate
// ==========================================

function TouchScrollTemplate(props: TouchScrollTemplateProps) {
  useAppShell();
  var scrollConfig = props.config;
  var [content, setContent] = useState<ScrollSection[]>([]);
  var [loading, setLoading] = useState(true);
  var [error, setError] = useState<string | null>(null);

  var idle = useIdleTimer({
    enabled: true,
    inactivityTimeout: scrollConfig.inactivityTimeout,
    hasContent: content.length > 0,
    hasContentError: error !== null,
  });

  var { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'touch-scroll',
    instanceId: props.instanceId,
  });

  var loadContent = useCallback(
    async function () {
      try {
        setLoading(true);
        setError(null);
        var response = await fetchWithTimeout(
          scrollConfig.contentUrl,
          {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
            },
          },
          10000
        );
        if (!response.ok) {
          throw new Error('Failed to fetch content: ' + response.status);
        }
        var data = await response.json();
        if (Array.isArray(data)) {
          setContent(data);
        } else {
          throw new Error('Invalid content format');
        }
      } catch (err) {
        var message = err instanceof Error ? err.message : 'Failed to load content';
        setError(message);
        console.error('TouchScrollTemplate: Failed to load content:', err);
      } finally {
        setLoading(false);
      }
    },
    [scrollConfig.contentUrl]
  );

  useEffect(
    function () {
      loadContent();
    },
    [loadContent]
  );

  useContentUpdates({
    onConfigUpdated: function () {
      console.log('TouchScrollTemplate: Config update detected, reloading content...');
      loadContent();
    },
  });

  useEffect(
    function () {
      if (loading) {
        setStatus('loading');
      } else if (error) {
        setStatus('error');
      } else {
        setStatus('playing');
      }
    },
    [loading, error, setStatus]
  );

  if (loading) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#000',
          color: '#fff',
          fontSize: '2rem',
          fontFamily: 'system-ui',
        }}
      >
        Loading content...
      </div>
    );
  }

  if (error) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#000',
          color: '#f44',
          fontSize: '1.5rem',
          fontFamily: 'system-ui',
          textAlign: 'center',
          padding: '2rem',
        }}
      >
        <div>
          <div style={{ marginBottom: '1rem' }}>Error loading content</div>
          <div style={{ fontSize: '1rem', color: '#aaa' }}>{error}</div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <TouchScroller
        content={content}
        autoScroll={scrollConfig.autoScroll}
        autoScrollSpeed={scrollConfig.autoScrollSpeed}
        inactivityTimeout={scrollConfig.inactivityTimeout}
        onInteraction={idle.resetInactivityTimer}
      />
      {scrollConfig.idle && <IdleScreen isIdle={idle.isIdle} idle={scrollConfig.idle} />}
    </div>
  );
}

export { TouchScrollTemplate };
export type { TouchScrollTemplateProps };
