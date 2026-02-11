'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import type { PlaylistItem } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface MediaViewerProps {
  items: PlaylistItem[];
  selectedItemId: string;
  onClose: () => void;
}

interface TouchState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  isDragging: boolean;
}

interface ZoomState {
  scale: number;
  translateX: number;
  translateY: number;
}

// ==========================================
// Component
// ==========================================

export function MediaViewer(props: MediaViewerProps) {
  var items = props.items;
  var selectedItemId = props.selectedItemId;
  var onClose = props.onClose;

  var [isVisible, setIsVisible] = useState(false);
  var [currentIndex, setCurrentIndex] = useState(0);
  var [zoomState, setZoomState] = useState<ZoomState>({
    scale: 1,
    translateX: 0,
    translateY: 0,
  });

  var touchStateRef = useRef<TouchState>({
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0,
    isDragging: false,
  });

  var pinchStartDistanceRef = useRef<number>(0);
  var containerRef = useRef<HTMLDivElement>(null);

  // ─── Find current item ────────────────────────────────────────

  useEffect(function () {
    var idx = items.findIndex(function (item) {
      return item.id === selectedItemId;
    });
    if (idx >= 0) {
      setCurrentIndex(idx);
    }
    // Fade in on mount
    requestAnimationFrame(function () {
      setIsVisible(true);
    });
  }, [items, selectedItemId]);

  var currentItem = items[currentIndex];

  // ─── Detect media type ────────────────────────────────────────

  function getMediaType(item: PlaylistItem): 'image' | 'video' | 'pdf' {
    if (item.type === 'video') return 'video';
    if (item.type === 'image') {
      var url = item.url.toLowerCase();
      if (url.endsWith('.pdf')) return 'pdf';
      if (item.metadata && item.metadata.type === 'pdf') return 'pdf';
      return 'image';
    }
    return 'image';
  }

  // ─── Navigation ───────────────────────────────────────────────

  var goNext = useCallback(function () {
    if (currentIndex < items.length - 1) {
      setCurrentIndex(currentIndex + 1);
      setZoomState({ scale: 1, translateX: 0, translateY: 0 });
    }
  }, [currentIndex, items.length]);

  var goPrevious = useCallback(function () {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
      setZoomState({ scale: 1, translateX: 0, translateY: 0 });
    }
  }, [currentIndex]);

  // ─── Touch handling ───────────────────────────────────────────

  var handleTouchStart = useCallback(function (e: any) {
    var touches = e.touches;
    if (touches.length === 1) {
      // Single touch - start drag
      touchStateRef.current = {
        startX: touches[0].clientX,
        startY: touches[0].clientY,
        currentX: touches[0].clientX,
        currentY: touches[0].clientY,
        isDragging: true,
      };
    } else if (touches.length === 2) {
      // Two fingers - start pinch
      var dx = touches[1].clientX - touches[0].clientX;
      var dy = touches[1].clientY - touches[0].clientY;
      var distance = Math.sqrt(dx * dx + dy * dy);
      pinchStartDistanceRef.current = distance;
    }
  }, []);

  var handleTouchMove = useCallback(function (e: any) {
    var touches = e.touches;
    if (touches.length === 1 && touchStateRef.current.isDragging) {
      touchStateRef.current.currentX = touches[0].clientX;
      touchStateRef.current.currentY = touches[0].clientY;
    } else if (touches.length === 2) {
      e.preventDefault();
      var dx = touches[1].clientX - touches[0].clientX;
      var dy = touches[1].clientY - touches[0].clientY;
      var distance = Math.sqrt(dx * dx + dy * dy);
      var delta = distance - pinchStartDistanceRef.current;
      var scaleDelta = delta / 200;
      var newScale = Math.max(1, Math.min(4, zoomState.scale + scaleDelta));
      setZoomState(function (prev) {
        return {
          ...prev,
          scale: newScale,
        };
      });
      pinchStartDistanceRef.current = distance;
    }
  }, [zoomState.scale]);

  var handleTouchEnd = useCallback(function (e: any) {
    var state = touchStateRef.current;
    if (state.isDragging && e.touches.length === 0) {
      var deltaX = state.currentX - state.startX;
      var deltaY = state.currentY - state.startY;

      // Horizontal swipe detection (threshold 50px)
      if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY) * 2) {
        if (deltaX > 0) {
          goPrevious();
        } else {
          goNext();
        }
      }

      touchStateRef.current.isDragging = false;
    }
  }, [goNext, goPrevious]);

  // ─── Close handler ────────────────────────────────────────────

  var handleClose = useCallback(function (e: any) {
    e.stopPropagation();
    setIsVisible(false);
    setTimeout(function () {
      onClose();
    }, 300);
  }, [onClose]);

  // ─── Render media content ─────────────────────────────────────

  var renderMediaContent = useCallback(function () {
    if (!currentItem) return null;

    var mediaType = getMediaType(currentItem);
    var contentStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    };

    if (mediaType === 'video') {
      return React.createElement(
        'div',
        { style: contentStyle },
        React.createElement(VideoPlayer, {
          src: currentItem.url,
          muted: false,
          volume: 100,
          fit: 'contain',
          backgroundColor: '#000',
          loop: false,
          autoPlay: true,
        })
      );
    }

    if (mediaType === 'image') {
      var imageWrapperStyle: React.CSSProperties = {
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        position: 'relative',
      };

      var imageStyle: React.CSSProperties = {
        maxWidth: '100%',
        maxHeight: '100%',
        objectFit: 'contain',
        transform: 'scale(' + zoomState.scale + ') translate(' + zoomState.translateX + 'px, ' + zoomState.translateY + 'px)',
        transition: 'transform 150ms ease-out',
        transformOrigin: 'center center',
        userSelect: 'none',
      };

      return React.createElement(
        'div',
        { style: imageWrapperStyle },
        React.createElement('img', {
          src: currentItem.url,
          alt: '',
          style: imageStyle,
          draggable: false,
        })
      );
    }

    if (mediaType === 'pdf') {
      // Simple PDF viewer - show message for now
      var pdfStyle: React.CSSProperties = {
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        gap: '16px',
        color: '#fff',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      };

      var pdfLinkStyle: React.CSSProperties = {
        color: '#fff',
        textDecoration: 'underline',
        fontSize: '16px',
        cursor: 'pointer',
      };

      return React.createElement(
        'div',
        { style: pdfStyle },
        React.createElement('div', null, 'PDF Document'),
        React.createElement(
          'a',
          {
            href: currentItem.url,
            target: '_blank',
            rel: 'noopener noreferrer',
            style: pdfLinkStyle,
          },
          'Open PDF'
        )
      );
    }

    return null;
  }, [currentItem, zoomState]);

  // ─── Render close button ──────────────────────────────────────

  var renderCloseButton = useCallback(function () {
    var buttonStyle: React.CSSProperties = {
      position: 'absolute',
      top: '32px',
      right: '32px',
      width: '56px',
      height: '56px',
      backgroundColor: 'rgba(255, 255, 255, 0.2)',
      border: 'none',
      borderRadius: '50%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      zIndex: 100,
      fontSize: '28px',
      color: '#fff',
      fontWeight: '300',
      userSelect: 'none',
      WebkitTapHighlightColor: 'transparent',
      transform: 'translateZ(0)',
      transition: 'background-color 150ms ease',
    };

    return React.createElement(
      'button',
      {
        style: buttonStyle,
        onTouchStart: handleClose,
        onClick: handleClose,
      },
      '\u00D7'
    );
  }, [handleClose]);

  // ─── Main render ──────────────────────────────────────────────

  var overlayStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    backgroundColor: '#000',
    zIndex: 100,
    opacity: isVisible ? 1 : 0,
    transition: 'opacity 300ms ease-in-out',
    transform: 'translateZ(0)',
  };

  var contentContainerStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  };

  return React.createElement(
    'div',
    {
      ref: containerRef,
      style: overlayStyle,
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
    },
    React.createElement(
      'div',
      { style: contentContainerStyle },
      renderMediaContent()
    ),
    renderCloseButton()
  );
}
