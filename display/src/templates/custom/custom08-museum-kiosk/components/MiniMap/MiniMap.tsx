import { useEffect, useRef, useMemo } from 'react';
import type { CategoryId, GalleryId } from '../../types';
import { galleries } from '../../data/galleries';
import { categoriesById } from '../../data/categories';
import { categoryViewports } from '../../data/mapViewports';
import mapSvgUrl from '../../svg/museum-map.svg';
import './MiniMap.css';

interface MiniMapProps {
  readonly visible: boolean;
  readonly activeCategoryId: CategoryId | null;
  readonly activeGalleryId: GalleryId | null;
}

/**
 * Parse CSS transform string: "translate(X%, Y%) scale(S)"
 */
function parseTransform(transform: string): {
  tx: number;
  ty: number;
  scale: number;
} {
  const translateMatch = transform.match(
    /translate\(\s*([^,]+),\s*([^)]+)\)/
  );
  const scaleMatch = transform.match(/scale\(\s*([^)]+)\)/);

  const tx = translateMatch ? parseFloat(translateMatch[1]) : 0;
  const ty = translateMatch ? parseFloat(translateMatch[2]) : 0;
  const scale = scaleMatch ? parseFloat(scaleMatch[1]) : 1;

  return { tx, ty, scale };
}

/**
 * Compute the visible viewport rectangle in percentage coordinates.
 */
function computeViewportRect(transform: string) {
  const { tx, ty, scale } = parseTransform(transform);

  const left = 50 + (-50 - tx) / scale;
  const top = 50 + (-50 - ty) / scale;
  const width = 100 / scale;
  const height = 100 / scale;

  return { left, top, width, height };
}

/** Sanitize SVG for minimap: strip scripts, event handlers, text elements */
function sanitizeMiniSvg(svgText: string): Element {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.documentElement;

  // Remove dangerous elements
  const dangerous = svgEl.querySelectorAll('script, foreignObject');
  for (let d = 0; d < dangerous.length; d++) {
    const parent = dangerous[d].parentNode;
    if (parent) parent.removeChild(dangerous[d]);
  }

  // Remove inline event handlers
  const allEls = svgEl.querySelectorAll('*');
  for (let i = 0; i < allEls.length; i++) {
    const el = allEls[i];
    for (let a = el.attributes.length - 1; a >= 0; a--) {
      if (el.attributes[a].name.startsWith('on')) {
        el.removeAttribute(el.attributes[a].name);
      }
    }
  }

  // Remove all text elements (too small to read in minimap)
  const textEls = svgEl.querySelectorAll('text');
  for (let t = 0; t < textEls.length; t++) {
    const parent = textEls[t].parentNode;
    if (parent) parent.removeChild(textEls[t]);
  }

  // Remove broken linked images
  const images = svgEl.querySelectorAll('image');
  for (let im = 0; im < images.length; im++) {
    const href = images[im].getAttribute('href')
      || images[im].getAttributeNS('http://www.w3.org/1999/xlink', 'href')
      || '';
    if (href && !href.startsWith('data:') && !href.startsWith('http')) {
      const parent = images[im].parentNode;
      if (parent) parent.removeChild(images[im]);
    }
  }

  return svgEl;
}

export function MiniMap({
  visible,
  activeCategoryId,
  activeGalleryId,
}: MiniMapProps) {
  const svgContainerRef = useRef<HTMLDivElement>(null);

  // Load SVG inline
  useEffect(function loadSvg() {
    const container = svgContainerRef.current;
    if (!container) return;

    const controller = new AbortController();

    fetch(mapSvgUrl, { signal: controller.signal })
      .then(function (res) { return res.text(); })
      .then(function (svgText) {
        if (controller.signal.aborted) return;

        const svgEl = sanitizeMiniSvg(svgText);
        svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');

        // Clear container and append
        while (container.firstChild) {
          container.removeChild(container.firstChild);
        }
        container.appendChild(svgEl);

        // Tag gallery groups for visual state styling (non-interactive)
        for (let g = 0; g < galleries.length; g++) {
          const groupEl = svgEl.querySelector('#' + galleries[g].svgGroupId) as HTMLElement | null;
          if (groupEl) {
            groupEl.setAttribute('data-gallery-id', galleries[g].id);
          }
        }
      })
      .catch(function (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        console.error('MiniMap: Failed to load SVG:', err);
      });

    return function cleanup() {
      controller.abort();
    };
  }, []);

  // Apply visual states: keep active category galleries in color, gray out the rest
  useEffect(function applyStates() {
    const container = svgContainerRef.current;
    if (!container) return;

    for (let g = 0; g < galleries.length; g++) {
      const gallery = galleries[g];
      const groupEl = container.querySelector('#' + gallery.svgGroupId) as HTMLElement | null;
      if (!groupEl) continue;

      // Reset
      groupEl.style.opacity = '';
      groupEl.style.filter = '';

      if (activeGalleryId) {
        if (gallery.id === activeGalleryId) {
          groupEl.style.opacity = '1';
          groupEl.style.filter = 'none';
        } else if (gallery.categoryId === activeCategoryId) {
          groupEl.style.opacity = '0.7';
          groupEl.style.filter = 'none';
        } else {
          groupEl.style.opacity = '0.5';
          groupEl.style.filter = 'grayscale(1)';
        }
      } else if (activeCategoryId) {
        if (gallery.categoryId === activeCategoryId) {
          groupEl.style.opacity = '1';
          groupEl.style.filter = 'none';
        } else {
          groupEl.style.opacity = '0.5';
          groupEl.style.filter = 'grayscale(1)';
        }
      }
    }

    // Gray out non-gallery structural groups when a category is selected
    var nonGalleryIds = [
      'entry_room', 'Lifts', 'men_s_restroom', 'restroom',
      'staircase', 'recording_room', 'programing_area',
      'gallery_Proluge', 'entry',
      'Layer_1-2',
    ];
    for (var ng = 0; ng < nonGalleryIds.length; ng++) {
      var ngEl = container.querySelector('#' + nonGalleryIds[ng]) as HTMLElement | null;
      if (!ngEl) continue;
      if (activeCategoryId) {
        ngEl.style.opacity = '0.5';
        ngEl.style.filter = 'grayscale(1)';
      } else {
        ngEl.style.opacity = '';
        ngEl.style.filter = '';
      }
    }
  }, [activeCategoryId, activeGalleryId]);

  // Compute viewport rect (must be before any conditional return)
  const transform = activeCategoryId
    ? categoryViewports[activeCategoryId].transform
    : 'translate(0px, 0px) scale(1)';

  const viewportRect = useMemo(
    () => computeViewportRect(transform),
    [transform]
  );

  const categoryColor = activeCategoryId
    ? categoriesById[activeCategoryId].color
    : undefined;

  return (
    <div className="mini-map" style={{ display: visible ? '' : 'none' }}>
      <div className="mini-map__frame">
        {/* Inline SVG (non-interactive key map) */}
        <div className="mini-map__svg-layer" ref={svgContainerRef} style={{ pointerEvents: 'none' }} />

        {/* Viewport rectangle -- shows current visible area */}
        <div
          className="mini-map__viewport-rect"
          style={{
            left: viewportRect.left + '%',
            top: viewportRect.top + '%',
            width: viewportRect.width + '%',
            height: viewportRect.height + '%',
            ...(categoryColor
              ? ({ '--viewport-color': categoryColor } as React.CSSProperties)
              : {}),
          }}
        />
      </div>
    </div>
  );
}
