import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { TouchScroller } from '@/components/interactive/TouchScroller';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { fetchWithTimeout } from '@/lib/api';
import { config } from '@/lib/config';
import type { TouchScrollConfig, PlaylistItem } from '@/lib/types';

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

interface PlaylistDocument {
  id: string;
  label: string;
  caption?: string;
  sourceLabel?: string;
  thumbnailUrl: string;
  pages: ScrollSection[];
  isTranslation: boolean;
  translationForDocumentId?: string;
  hasTranslation: boolean;
  translationDocumentId?: string;
}

interface TouchScrollTemplateProps {
  config: TouchScrollConfig;
  instanceId: string;
}

function playlistItemToSection(item: PlaylistItem, index: number): ScrollSection {
  return {
    id: item.id || String(index),
    type: item.type === 'video' ? 'video' : 'image',
    content: item.url,
    caption: undefined,
  };
}

function getDocumentGroups(items: PlaylistItem[]): PlaylistDocument[] {
  const grouped = new Map<string, PlaylistItem[]>();
  let hasExplicitDocumentIndex = false;

  items.forEach((item) => {
    const rawIndex = item.metadata?.documentIndex;
    let key: string;
    if (rawIndex === undefined || rawIndex === null || rawIndex === '') {
      key = '__default__';
    } else {
      hasExplicitDocumentIndex = true;
      key = String(rawIndex);
    }
    const list = grouped.get(key) || [];
    list.push(item);
    grouped.set(key, list);
  });

  if (!hasExplicitDocumentIndex) return [];

  const orderedKeys = Array.from(grouped.keys()).sort((a, b) => {
    if (a === '__default__') return 1;
    if (b === '__default__') return -1;
    const numA = Number(a);
    const numB = Number(b);
    if (!Number.isNaN(numA) && !Number.isNaN(numB)) return numA - numB;
    return a.localeCompare(b);
  });

  return orderedKeys.map((key, idx) => {
    const pages = grouped.get(key) || [];
    const first = pages[0];
    const sectionPages = pages.map(playlistItemToSection);
    const firstImage = pages.find((page) => { return page.type !== 'video'; });
    const metadata = (first?.metadata || {}) as Record<string, unknown>;
    const rawTranslationFor = metadata.translationForDocumentIndex;
    const rawTranslationDocument = metadata.translationDocumentIndex;
    const rawLabel = metadata.documentLabel;

    return {
      id: key,
      label: (typeof rawLabel === 'string' && rawLabel.trim().length > 0)
        ? rawLabel
        : `Document ${idx + 1}`,
      caption: (first?.metadata?.documentCaption as string) || (first?.metadata?.caption as string) || '',
      sourceLabel: (first?.metadata?.documentSourceLabel as string) || '',
      thumbnailUrl: firstImage?.url || first?.url || '',
      pages: sectionPages,
      isTranslation: Boolean(metadata.isTranslationDocument),
      translationForDocumentId: rawTranslationFor === undefined ? undefined : String(rawTranslationFor),
      hasTranslation: Boolean(metadata.documentHasTranslation),
      translationDocumentId: rawTranslationDocument === undefined ? undefined : String(rawTranslationDocument),
    };
  }).filter((doc) => { return doc.pages.length > 0; });
}

// ==========================================
// TouchScrollTemplate
// ==========================================

function TouchScrollTemplate(props: TouchScrollTemplateProps) {
  useAppShell();
  const scrollConfig = props.config;
  const normalizedFit = scrollConfig.fit === 'cover' || scrollConfig.fit === 'contain'
    ? scrollConfig.fit
    : 'contain';

  // Determine content mode: playlist-based or legacy contentUrl
  const usePlaylistMode = Boolean(scrollConfig.playlistId);

  // Legacy content URL mode
  const contentUrlTuple = useState<ScrollSection[]>([]);
  const urlContent = contentUrlTuple[0];
  const setUrlContent = contentUrlTuple[1];
  const urlLoadingTuple = useState(!usePlaylistMode);
  const urlLoading = urlLoadingTuple[0];
  const setUrlLoading = urlLoadingTuple[1];
  const urlErrorTuple = useState<string | null>(null);
  const urlError = urlErrorTuple[0];
  const setUrlError = urlErrorTuple[1];

  // Playlist mode
  const playlist = usePlaylist({
    playlistId: scrollConfig.playlistId || '',
    defaultDuration: 0, // not used for scroll
    shuffle: false,
    loop: false,
    enabled: usePlaylistMode,
    autoAdvance: false, // no auto-advance in scroll mode
  });

  const playlistSections = useMemo(() => {
    if (!usePlaylistMode) return [];
    return playlist.items.map((item, i) => {
      return {
        id: item.id || String(i),
        type: item.type === 'video' ? 'video' : 'image',
        content: item.url,
        caption: undefined,
      } as ScrollSection;
    });
  }, [usePlaylistMode, playlist.items]);

  const playlistDocuments = useMemo(() => {
    if (!usePlaylistMode) return [];
    return getDocumentGroups(playlist.items);
  }, [usePlaylistMode, playlist.items]);

  const documentById = useMemo(() => {
    return new Map(playlistDocuments.map((doc) => {
      return [doc.id, doc] as const;
    }));
  }, [playlistDocuments]);

  const rootDocuments = useMemo(() => {
    return playlistDocuments.filter((doc) => { return !doc.isTranslation; });
  }, [playlistDocuments]);

  const supportsDocumentHome = usePlaylistMode && rootDocuments.length >= 2;
  const activeDocumentIdTuple = useState<string | null>(null);
  const activeDocumentId = activeDocumentIdTuple[0];
  const setActiveDocumentId = activeDocumentIdTuple[1];
  const chooserDocumentIdTuple = useState<string | null>(null);
  const chooserDocumentId = chooserDocumentIdTuple[0];
  const setChooserDocumentId = chooserDocumentIdTuple[1];
  const jumpToSectionIdTuple = useState<string | null>(null);
  const jumpToSectionId = jumpToSectionIdTuple[0];
  const setJumpToSectionId = jumpToSectionIdTuple[1];

  const activeDocument = useMemo(() => {
    if (!supportsDocumentHome || !activeDocumentId) return null;
    return documentById.get(activeDocumentId) || null;
  }, [supportsDocumentHome, activeDocumentId, documentById]);

  const chooserDocument = useMemo(() => {
    if (!supportsDocumentHome || !chooserDocumentId) return null;
    return documentById.get(chooserDocumentId) || null;
  }, [supportsDocumentHome, chooserDocumentId, documentById]);

  const idle = useIdleTimer({
    enabled: Boolean((scrollConfig.idle && scrollConfig.idle.url) || scrollConfig.resetToFirstFrame),
    inactivityTimeout: scrollConfig.inactivityTimeout || 30000,
    hasContent: usePlaylistMode ? playlist.items.length > 0 : urlContent.length > 0,
    hasContentError: usePlaylistMode ? Boolean(playlist.error) : urlError !== null,
  });

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'touch-scroll',
    instanceId: props.instanceId,
  });

  // Legacy: fetch content from URL
  const loadUrlContent = useCallback(
    async () => {
      if (usePlaylistMode || !scrollConfig.contentUrl) return;
      try {
        setUrlLoading(true);
        setUrlError(null);
        const response = await fetchWithTimeout(
          scrollConfig.contentUrl,
          { method: 'GET', headers: { 'Content-Type': 'application/json' } },
          10000
        );
        if (!response.ok) {
          throw new Error('Failed to fetch content: ' + response.status);
        }
        const data = await response.json();
        if (Array.isArray(data)) {
          setUrlContent(data);
        } else {
          throw new Error('Invalid content format');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load content';
        setUrlError(message);
      } finally {
        setUrlLoading(false);
      }
    },
    [scrollConfig.contentUrl, usePlaylistMode]
  );

  useEffect(() => {
    if (!usePlaylistMode) loadUrlContent();
  }, [loadUrlContent, usePlaylistMode]);

  useEffect(() => {
    if (!supportsDocumentHome) {
      if (activeDocumentId !== null) setActiveDocumentId(null);
      if (chooserDocumentId !== null) setChooserDocumentId(null);
      if (jumpToSectionId !== null) setJumpToSectionId(null);
      return;
    }

    if (activeDocumentId && !documentById.has(activeDocumentId)) {
      setActiveDocumentId(null);
      setJumpToSectionId(null);
    }
    if (chooserDocumentId && !documentById.has(chooserDocumentId)) {
      setChooserDocumentId(null);
    }
  }, [
    supportsDocumentHome,
    documentById,
    activeDocumentId,
    chooserDocumentId,
    jumpToSectionId,
  ]);

  useEffect(() => {
    if (!supportsDocumentHome || !activeDocumentId) return;
    const doc = documentById.get(activeDocumentId);
    const firstPage = doc?.pages[0];
    setJumpToSectionId(firstPage ? firstPage.id : null);
  }, [supportsDocumentHome, activeDocumentId, documentById]);

  useEffect(() => {
    if (!supportsDocumentHome || !idle.isIdle) return;
    if (activeDocumentId !== null) {
      setActiveDocumentId(null);
      setJumpToSectionId(null);
    }
    if (chooserDocumentId !== null) {
      setChooserDocumentId(null);
    }
  }, [supportsDocumentHome, idle.isIdle, activeDocumentId, chooserDocumentId]);

  const openDocument = useCallback((docId: string) => {
    const doc = documentById.get(docId);
    if (!doc) return;

    const hasLinkedTranslation = Boolean(
      doc.hasTranslation
      && doc.translationDocumentId
      && documentById.get(doc.translationDocumentId)
    );

    if (hasLinkedTranslation) {
      setChooserDocumentId(doc.id);
      setActiveDocumentId(null);
      setJumpToSectionId(null);
      idle.resetInactivityTimer();
      return;
    }

    const firstPage = doc.pages[0];
    setChooserDocumentId(null);
    setActiveDocumentId(docId);
    setJumpToSectionId(firstPage ? firstPage.id : null);
    idle.resetInactivityTimer();
  }, [documentById, idle.resetInactivityTimer]);

  const openDocumentVariant = useCallback((docId: string) => {
    const doc = documentById.get(docId);
    if (!doc) return;
    const firstPage = doc.pages[0];
    setActiveDocumentId(docId);
    setJumpToSectionId(firstPage ? firstPage.id : null);
    setChooserDocumentId(null);
    idle.resetInactivityTimer();
  }, [documentById, idle.resetInactivityTimer]);

  const closeDocument = useCallback(() => {
    setActiveDocumentId(null);
    setChooserDocumentId(null);
    setJumpToSectionId(null);
    idle.resetInactivityTimer();
  }, [idle.resetInactivityTimer]);

  const jumpToSection = useCallback((sectionId: string) => {
    setJumpToSectionId(sectionId);
    idle.resetInactivityTimer();
  }, [idle.resetInactivityTimer]);

  let sections: ScrollSection[] = urlContent;
  if (usePlaylistMode) {
    if (supportsDocumentHome && activeDocument) {
      sections = activeDocument.pages;
    } else {
      sections = playlistSections;
    }
  }

  const isLoading = usePlaylistMode ? playlist.isLoading : urlLoading;
  const hasError = usePlaylistMode ? Boolean(playlist.error) : urlError !== null;
  const errorMessage = usePlaylistMode
    ? (playlist.error ? playlist.error.message : '')
    : (urlError || '');

  useContentUpdates({
    onPlaylistUpdated: (playlistId) => {
      if (usePlaylistMode && playlistId === scrollConfig.playlistId) {
        playlist.refresh();
      }
    },
    onConfigUpdated: () => {
      if (!usePlaylistMode) loadUrlContent();
    },
  });

  useEffect(() => {
    if (isLoading) {
      setStatus('loading');
    } else if (hasError) {
      setStatus('error');
    } else {
      setStatus('playing');
    }
  }, [isLoading, hasError, setStatus]);

  if (isLoading) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: scrollConfig.backgroundColor || '#000',
        color: '#fff', fontSize: '2rem', fontFamily: 'system-ui',
      }}>
        Loading content...
      </div>
    );
  }

  if (hasError) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: scrollConfig.backgroundColor || '#000',
        color: '#f44', fontSize: '1.5rem', fontFamily: 'system-ui',
        textAlign: 'center', padding: '2rem',
      }}>
        <div>
          <div style={{ marginBottom: '1rem' }}>Error loading content</div>
          <div style={{ fontSize: '1rem', color: '#aaa' }}>{errorMessage}</div>
        </div>
      </div>
    );
  }

  const renderDocumentCards = (
    documents: PlaylistDocument[],
    onSelect: (docId: string) => void
  ) => {
    return (
      <div style={{
        width: '100%',
        height: '100%',
        backgroundColor: scrollConfig.backgroundColor || '#000',
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        padding: '18px',
        boxSizing: 'border-box',
      }}>
        {documents.map((doc, index) => {
          return (
            <div
              key={doc.id}
              onClick={() => { onSelect(doc.id); }}
              style={{
                flex: '1 1 0',
                minHeight: 0,
                width: '100%',
                border: '1px solid rgba(255,255,255,0.22)',
                borderRadius: 0,
                overflow: 'hidden',
                cursor: 'pointer',
                backgroundColor: '#000',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div style={{
                flex: '1 1 auto',
                minHeight: 0,
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#000',
              }}>
                {doc.thumbnailUrl ? (
                  <img
                    src={doc.thumbnailUrl}
                    alt={doc.caption || doc.label}
                    draggable={false}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      objectPosition: 'center center',
                      display: 'block',
                    }}
                  />
                ) : (
                  <div style={{ color: '#ddd', fontSize: '1.05rem', fontFamily: 'system-ui' }}>
                    {doc.label}
                  </div>
                )}
              </div>
              <div style={{
                borderTop: '1px solid rgba(255,255,255,0.16)',
                padding: '10px 14px',
                color: '#fff',
                fontFamily: 'system-ui',
                fontSize: '1rem',
                lineHeight: 1.35,
                textAlign: 'center',
              }}>
                {doc.caption || doc.label || `Document ${index + 1}`}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (supportsDocumentHome && chooserDocument) {
    const translationDoc = chooserDocument.translationDocumentId
      ? documentById.get(chooserDocument.translationDocumentId)
      : null;
    const chooserCards = [chooserDocument, translationDoc].filter(Boolean) as PlaylistDocument[];

    return (
      <div style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden' }}>
        {renderDocumentCards(chooserCards, openDocumentVariant)}
        {scrollConfig.idle && scrollConfig.idle.url && (
          <IdleScreen isIdle={idle.isIdle} idle={scrollConfig.idle} />
        )}
      </div>
    );
  }

  if (supportsDocumentHome && !activeDocument) {
    return (
      <div style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden' }}>
        {renderDocumentCards(rootDocuments, openDocument)}
        {scrollConfig.idle && scrollConfig.idle.url && (
          <IdleScreen isIdle={idle.isIdle} idle={scrollConfig.idle} />
        )}
      </div>
    );
  }

  const thumbnailBarHeight = supportsDocumentHome ? 132 : 0;

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden' }}>
      {supportsDocumentHome && (
        <button
          type="button"
          onClick={closeDocument}
          style={{
            position: 'absolute',
            top: '14px',
            left: '14px',
            zIndex: 30,
            width: '48px',
            height: '48px',
            borderRadius: '24px',
            border: 'none',
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            color: '#fff',
            fontSize: '1.35rem',
            lineHeight: 1,
            cursor: 'pointer',
          }}
        >
          {'\u2302'}
        </button>
      )}
      <div style={{
        width: '100%',
        height: supportsDocumentHome ? `calc(100% - ${thumbnailBarHeight}px)` : '100%',
      }}>
        <TouchScroller
          content={sections}
          autoScroll={scrollConfig.autoScroll}
          autoScrollSpeed={scrollConfig.autoScrollSpeed}
          inactivityTimeout={scrollConfig.inactivityTimeout || 30000}
          onInteraction={idle.resetInactivityTimer}
          backgroundColor={scrollConfig.backgroundColor}
          fit={normalizedFit}
          resetToFirstFrame={scrollConfig.resetToFirstFrame}
          isIdle={idle.isIdle}
          jumpToSectionId={supportsDocumentHome ? jumpToSectionId : null}
        />
      </div>
      {supportsDocumentHome && activeDocument && (
        <div style={{
          width: '100%',
          height: `${thumbnailBarHeight}px`,
          backgroundColor: 'rgba(6, 6, 6, 0.96)',
          borderTop: '1px solid rgba(255, 255, 255, 0.18)',
          display: 'flex',
          alignItems: 'center',
          padding: '10px 12px',
          boxSizing: 'border-box',
          overflowX: 'auto',
          overflowY: 'hidden',
          gap: '12px',
        }}>
          {activeDocument.pages.map((page, index) => {
            const isSelected = jumpToSectionId
              ? jumpToSectionId === page.id
              : index === 0;
            return (
              <button
                key={page.id + '-' + String(index)}
                type="button"
                onClick={() => { jumpToSection(page.id); }}
                style={{
                  width: '150px',
                  minWidth: '150px',
                  height: '100%',
                  border: isSelected
                    ? '2px solid #c3b47d'
                    : '1px solid rgba(255, 255, 255, 0.35)',
                  backgroundColor: '#111',
                  borderRadius: '4px',
                  padding: 0,
                  overflow: 'hidden',
                  cursor: 'pointer',
                  display: 'block',
                }}
              >
                {page.type === 'video' ? (
                  <div style={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#ddd',
                    fontFamily: 'system-ui',
                    fontSize: '0.92rem',
                  }}>
                    {`Video ${index + 1}`}
                  </div>
                ) : (
                  <img
                    src={page.content}
                    alt={`Page ${index + 1}`}
                    draggable={false}
                    loading={index > 3 ? 'lazy' : 'eager'}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      objectPosition: 'center center',
                      display: 'block',
                      backgroundColor: '#000',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
      {scrollConfig.idle && scrollConfig.idle.url && (
        <IdleScreen isIdle={idle.isIdle} idle={scrollConfig.idle} />
      )}
    </div>
  );
}

export { TouchScrollTemplate };
export type { TouchScrollTemplateProps };
