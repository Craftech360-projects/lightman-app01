import { useEffect, useRef, useState } from 'react';
import type { ViewState, CategoryId, GalleryId, EditorConfig } from '../../types';
import { galleries, galleriesById } from '../../data/galleries';
import { categoriesById } from '../../data/categories';
import editorConfigRaw from '../../data/editorConfig.json';
import {
  screensaverViewport,
  categoriesViewport,
  categoryViewports,
  youAreHerePosition,
} from '../../data/mapViewports';
import mapSvgUrl from '../../svg/museum-map.svg';
import './MuseumMap.css';

const editorConfig = editorConfigRaw as unknown as EditorConfig;

/** Non-gallery structural SVG groups that should be hidden when a category is selected */
const structuralGroupIds = [
  'entry_room', 'Lifts', 'men_s_restroom', 'restroom',
  'staircase', 'recording_room', 'gallery_people_garden', 'programing_area',
];

/** Auxiliary SVG groups to hide when a category is selected */
const auxiliaryGroupIds = [
  'gallery_Proluge', 'entry',
];

/** CSS classes for "GALLERY N" vector-text labels in the SVG (path-based, not <text>) */
const galleryNumberLabelClasses: Record<string, string> = {
  'wipro-experience': 'st86',   // Gallery 1
  'prologue': 'st51',           // Gallery 2
  'people-garden': 'st58',      // Gallery 3
  'factory-experience': 'st62', // Gallery 4
  'consumer-care': 'st91',      // Gallery 5
  'wintrol': 'st93',            // Gallery 6
  'it-story': 'st17',           // Gallery 7
  'spirit-of-wipro': 'st98',    // Gallery 8
  'foundation': 'st54',         // Gallery 9
};

interface MuseumMapProps {
  readonly viewState: ViewState;
  readonly onSelectCategory?: (categoryId: CategoryId) => void;
  readonly onSelectGallery?: (galleryId: GalleryId) => void;
  readonly onDeselectGallery?: () => void;
}

function getTransformForState(viewState: ViewState): string {
  if (viewState.screen === 'gallery-view' && viewState.activeCategoryId) {
    return categoryViewports[viewState.activeCategoryId].transform;
  }
  if (viewState.screen === 'category-view' && viewState.activeCategoryId) {
    return categoryViewports[viewState.activeCategoryId].transform;
  }
  if (viewState.screen === 'categories') {
    return categoriesViewport.transform;
  }
  return screensaverViewport.transform;
}

/**
 * Determine the color state name for a gallery given the current view state.
 */
function getStateName(
  galleryId: string,
  galleryCategoryId: string,
  viewState: ViewState,
  showPaths?: boolean,
): string {
  if (viewState.screen === 'screensaver' || viewState.screen === 'categories') {
    return 'default';
  }
  if (showPaths && galleryCategoryId === 'businesses') {
    return 'gallery_inactive';
  }
  if (viewState.screen === 'category-view') {
    return galleryCategoryId === viewState.activeCategoryId
      ? 'category_active'
      : 'category_inactive';
  }
  if (viewState.screen === 'gallery-view') {
    if (galleryId === viewState.activeGalleryId) return 'gallery_active';
    if (galleryCategoryId === viewState.activeCategoryId) return 'gallery_inactive';
    return 'category_inactive';
  }
  return 'default';
}

/**
 * Stamp data-editor-id attributes on fillable elements inside gallery groups.
 */
function stampEditorIds(svgEl: Element) {
  for (let gi = 0; gi < galleries.length; gi++) {
    const groupEl = svgEl.querySelector('#' + galleries[gi].svgGroupId);
    if (!groupEl) continue;

    const shapes = groupEl.querySelectorAll('path, polygon, rect, line, polyline, circle');
    const usedIds: Record<string, boolean> = {};
    let counter = 0;

    for (let si = 0; si < shapes.length; si++) {
      const shape = shapes[si];
      const nativeId = shape.id || '';
      if (nativeId && !usedIds[nativeId]) {
        usedIds[nativeId] = true;
        continue;
      }
      const editorId = galleries[gi].svgGroupId + '__el_' + counter;
      counter++;
      shape.setAttribute('data-editor-id', editorId);
      usedIds[editorId] = true;
    }
  }
}

/**
 * Find an element inside a container by its editor ID.
 */
function findElementByEditorId(container: Element, id: string): Element | null {
  const doc = container.ownerDocument;
  if (doc) {
    const found = doc.getElementById(id);
    if (found && container.contains(found)) return found;
  }
  const safeId = id.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return container.querySelector('[data-editor-id="' + safeId + '"]');
}

/**
 * Check if an SVG element's fill references a pattern url(#...).
 */
function getPatternFillId(element: Element): string | null {
  const fillAttr = element.getAttribute('fill') || '';
  if (fillAttr.indexOf('url(') !== -1) {
    const match = fillAttr.match(/url\(\s*#([^)]+)\s*\)/);
    return match ? match[1] : null;
  }
  try {
    const computed = window.getComputedStyle(element);
    const computedFill = computed.getPropertyValue('fill') || '';
    if (computedFill.indexOf('url(') !== -1) {
      const match2 = computedFill.match(/#([^"')]+)/);
      return match2 ? match2[1] : null;
    }
  } catch (_e) {
    // Ignore
  }
  return null;
}

/** Lighten a hex color by adding a fixed amount to each channel */
function lightenColor(hex: string, amount: number): string {
  const r = Math.min(255, parseInt(hex.slice(1, 3), 16) + amount);
  const g = Math.min(255, parseInt(hex.slice(3, 5), 16) + amount);
  const b = Math.min(255, parseInt(hex.slice(5, 7), 16) + amount);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

/**
 * For elements with SVG pattern fills, clone the pattern and tint it.
 */
function applyTintedPatternFill(
  svgContainer: Element,
  element: Element,
  targetColor: string,
  stateKey: string,
): boolean {
  const patternId = getPatternFillId(element);
  if (!patternId) return false;

  const originalPattern = svgContainer.querySelector('#' + patternId);
  if (!originalPattern) return false;

  const cloneId = patternId + '__tint_' + stateKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  let existingClone = svgContainer.querySelector('#' + cloneId);

  if (!existingClone) {
    const clone = originalPattern.cloneNode(true) as Element;
    clone.setAttribute('id', cloneId);
    if (originalPattern.parentNode) {
      originalPattern.parentNode.insertBefore(clone, originalPattern.nextSibling);
    }
    existingClone = clone;
  }

  const lighterShade = lightenColor(targetColor, 40);
  const cloneRects = existingClone.querySelectorAll('rect');
  for (let cr = 0; cr < cloneRects.length; cr++) {
    (cloneRects[cr] as unknown as HTMLElement).style.fill = targetColor;
  }
  const clonePaths = existingClone.querySelectorAll('path');
  for (let cp = 0; cp < clonePaths.length; cp++) {
    (clonePaths[cp] as unknown as HTMLElement).style.fill = lighterShade;
  }

  (element as HTMLElement).style.fill = 'url(#' + cloneId + ')';
  (element as HTMLElement).style.opacity = '1';

  return true;
}

/**
 * Apply a full color state to a gallery SVG group.
 */
function applyColorStateToGallery(
  svgContainer: Element,
  galleryId: string,
  stateName: string,
) {
  const gallery = galleriesById[galleryId];
  if (!gallery) return;

  const el = svgContainer.querySelector('#' + gallery.svgGroupId) as HTMLElement | null;
  if (!el) return;

  const colorConfig = editorConfig.colorStates[galleryId as keyof typeof editorConfig.colorStates];
  const stateConfig = colorConfig ? colorConfig[stateName as keyof typeof colorConfig] : null;
  if (!stateConfig) return;

  // Visibility
  if (stateConfig.visibility === 'hidden') {
    el.style.visibility = 'hidden';
    el.style.pointerEvents = 'none';
    el.style.filter = 'none';
    const textGroupEl = gallery.textGroupId ? svgContainer.querySelector('#' + gallery.textGroupId) as HTMLElement | null : null;
    if (textGroupEl) {
      textGroupEl.style.visibility = 'visible';
    }
  } else {
    el.style.visibility = '';
    el.style.opacity = String(stateConfig.opacity);
    el.style.pointerEvents = '';
    el.style.filter = 'none';
  }

  // Child group visibility + opacity
  if (stateConfig.visibility === 'visible') {
    const childGroups = el.querySelectorAll('g');
    for (let cg = 0; cg < childGroups.length; cg++) {
      (childGroups[cg] as unknown as HTMLElement).style.visibility = '';
      if (stateConfig.fillOverride || stateConfig.elementFills) {
        (childGroups[cg] as unknown as HTMLElement).style.opacity = '1';
      } else {
        (childGroups[cg] as unknown as HTMLElement).style.opacity = '';
      }
    }
  }

  // Fill override
  if (stateConfig.fillOverride) {
    const fills = el.querySelectorAll('path, polygon, rect, line, polyline, circle');
    if (stateConfig.fillOverride === 'transparent') {
      for (let ft = 0; ft < fills.length; ft++) {
        (fills[ft] as HTMLElement).style.display = 'none';
        (fills[ft] as HTMLElement).style.fill = '';
        (fills[ft] as HTMLElement).style.opacity = '';
      }
    } else {
      for (let ff = 0; ff < fills.length; ff++) {
        if (getPatternFillId(fills[ff])) continue;
        (fills[ff] as HTMLElement).style.display = '';
        (fills[ff] as HTMLElement).style.fill = stateConfig.fillOverride;
        (fills[ff] as HTMLElement).style.opacity = '1';
      }
    }
  } else {
    const clears = el.querySelectorAll('path, polygon, rect, line, polyline, circle');
    for (let c = 0; c < clears.length; c++) {
      (clears[c] as HTMLElement).style.fill = '';
      (clears[c] as HTMLElement).style.display = '';
      (clears[c] as HTMLElement).style.opacity = '';
    }
  }

  // Per-element fills
  if (stateConfig.elementFills) {
    const efKeys = Object.keys(stateConfig.elementFills);
    for (let ef = 0; ef < efKeys.length; ef++) {
      let efEl = findElementByEditorId(el, efKeys[ef]);
      if (!efEl) efEl = findElementByEditorId(svgContainer, efKeys[ef]);
      if (efEl) {
        if (stateConfig.elementFills[efKeys[ef]] === 'transparent') {
          (efEl as HTMLElement).style.display = 'none';
          (efEl as HTMLElement).style.fill = '';
          (efEl as HTMLElement).style.opacity = '';
        } else {
          const tinted = applyTintedPatternFill(
            svgContainer, efEl, stateConfig.elementFills[efKeys[ef]],
            galleryId + '_' + stateName
          );
          if (!tinted) {
            (efEl as HTMLElement).style.display = '';
            (efEl as HTMLElement).style.fill = stateConfig.elementFills[efKeys[ef]];
            (efEl as HTMLElement).style.opacity = '1';
          }
        }
      }
    }
  }

  // Text state
  const textGroup = gallery.textGroupId ? svgContainer.querySelector('#' + gallery.textGroupId) as HTMLElement | null : null;
  if (textGroup && stateConfig.textVisibility) {
    textGroup.style.visibility = stateConfig.textVisibility === 'hidden' ? 'hidden' : 'visible';
  }
  if (textGroup && stateConfig.textFill) {
    const textEls = textGroup.querySelectorAll('text, tspan');
    for (let te = 0; te < textEls.length; te++) {
      (textEls[te] as HTMLElement).style.fill = stateConfig.textFill;
    }
  }
}

/**
 * Re-apply shared element fills for a set of galleries.
 */
function applySharedElementFills(
  svgContainer: Element,
  catGalleryIds: string[],
  activeGalleryId: string | null,
) {
  for (let gi = 0; gi < catGalleryIds.length; gi++) {
    const galId = catGalleryIds[gi];
    const colorCfg = editorConfig.colorStates[galId as keyof typeof editorConfig.colorStates];
    if (!colorCfg) continue;
    const stName = activeGalleryId == null
      ? 'category_active'
      : (galId === activeGalleryId ? 'gallery_active' : 'gallery_inactive');
    const stCfg = colorCfg[stName as keyof typeof colorCfg];
    if (stCfg && stCfg.elementFills) {
      const keys = Object.keys(stCfg.elementFills);
      for (let k = 0; k < keys.length; k++) {
        const el = findElementByEditorId(svgContainer, keys[k]);
        if (!el) continue;
        if (stCfg.elementFills[keys[k]] === 'transparent') {
          (el as HTMLElement).style.display = 'none';
          (el as HTMLElement).style.visibility = 'hidden';
        } else {
          const tinted = applyTintedPatternFill(
            svgContainer, el, stCfg.elementFills[keys[k]],
            galId + '_' + stName
          );
          if (!tinted) {
            (el as HTMLElement).style.display = '';
            (el as HTMLElement).style.visibility = 'visible';
            (el as HTMLElement).style.fill = stCfg.elementFills[keys[k]];
            (el as HTMLElement).style.opacity = '1';
          } else {
            (el as HTMLElement).style.display = '';
            (el as HTMLElement).style.visibility = 'visible';
          }
        }
      }
    }
  }
}

/** Sanitize SVG: strip scripts and inline event handlers */
function sanitizeSvg(svgText: string): Element {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.documentElement;

  svgEl.querySelectorAll('script, foreignObject').forEach((s) => s.remove());

  const allElements = svgEl.querySelectorAll('*');
  allElements.forEach((el) => {
    for (let a = el.attributes.length - 1; a >= 0; a--) {
      const attr = el.attributes[a];
      if (attr.name.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (attr.name === 'href' || attr.name === 'xlink:href') {
        const val = attr.value.trim();
        if (!val.startsWith('#') && !/^data:image\//i.test(val)) {
          el.removeAttribute(attr.name);
        }
      }
    }
  });

  return svgEl;
}

export function MuseumMap({ viewState, onSelectCategory, onSelectGallery, onDeselectGallery }: MuseumMapProps) {
  const svgContainerRef = useRef<HTMLDivElement>(null);
  const [svgViewBox, setSvgViewBox] = useState<{ w: number; h: number } | null>(null);
  const [poiLayerRect, setPoiLayerRect] = useState<{
    w: number; h: number; l: number; t: number;
  } | null>(null);
  const [showPaths, setShowPaths] = useState(false);
  const [tappedPoiId, setTappedPoiId] = useState<string | null>(null);
  const tappedPoiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear tapped POI when leaving category view
  useEffect(() => {
    if (viewState.screen !== 'category-view') {
      setTappedPoiId(null);
      if (tappedPoiTimerRef.current) clearTimeout(tappedPoiTimerRef.current);
    }
  }, [viewState.screen]);

  // Hand hint disabled — was causing gallery flash animations even without the hand visible
  const handHint = { active: false, flashGalleryId: null as string | null, positionX: 0, positionY: 0, isTapping: false };

  const transform = getTransformForState(viewState);

  // Load SVG inline with sanitization and abort handling
  useEffect(() => {
    const svgContainer = svgContainerRef.current;
    if (!svgContainer) return;

    const controller = new AbortController();

    fetch(mapSvgUrl, { signal: controller.signal })
      .then((res) => res.text())
      .then((svgText) => {
        if (controller.signal.aborted) return;

        const sanitizedSvg = sanitizeSvg(svgText);
        sanitizedSvg.setAttribute('preserveAspectRatio', 'xMidYMid slice');

        while (svgContainer.firstChild) {
          svgContainer.removeChild(svgContainer.firstChild);
        }
        svgContainer.appendChild(sanitizedSvg);

        const viewBox = sanitizedSvg.getAttribute('viewBox');
        if (viewBox) {
          const parts = viewBox.split(/[\s,]+/).map(Number);
          if (parts.length >= 4) {
            setSvgViewBox({ w: parts[2], h: parts[3] });
          }
        }

        // Remove white text labels from Layer 1
        const layer1 = sanitizedSvg.querySelector('#Layer_1-2');
        if (layer1) {
          const textEls = Array.from(layer1.querySelectorAll('text'));
          for (let i = 0; i < textEls.length; i++) {
            textEls[i].remove();
          }
          // Remove path-based gallery name labels (e.g. "Foundation", "IT Story")
          const nameLabels = Array.from(layer1.querySelectorAll('[id^="Layer_1-2-g-1-text-"]'));
          for (let nl = 0; nl < nameLabels.length; nl++) {
            nameLabels[nl].remove();
          }
        }

        // Show the outline layer
        const outlineGroup = sanitizedSvg.querySelector('#outline');
        if (outlineGroup) {
          (outlineGroup as HTMLElement).style.display = 'block';
          (outlineGroup as HTMLElement).style.opacity = '1';
          const firstGalleryGroup = sanitizedSvg.querySelector('#Proluge');
          if (firstGalleryGroup && outlineGroup.parentNode
              && firstGalleryGroup.parentNode === outlineGroup.parentNode) {
            outlineGroup.parentNode.insertBefore(outlineGroup, firstGalleryGroup);
          }
        }

        // Hide route paths layer
        const routeLayer = sanitizedSvg.querySelector('#Layer_21');
        if (routeLayer) {
          (routeLayer as HTMLElement).style.display = 'none';
          const st27Path = routeLayer.querySelector('.st27');
          if (st27Path) {
            (st27Path as HTMLElement).style.display = 'none';
          }
          const firstSibling = routeLayer.nextElementSibling;
          if (firstSibling && firstSibling.tagName.toLowerCase() === 'g' && !firstSibling.id) {
            firstSibling.setAttribute('data-route-extra', 'true');
            (firstSibling as HTMLElement).style.display = 'none';
            const secondSibling = firstSibling.nextElementSibling;
            if (secondSibling && secondSibling.tagName.toLowerCase() === 'g' && !secondSibling.id) {
              (secondSibling as HTMLElement).style.display = 'none';
            }
          }
        }

        // Remove broken linked images
        const linkedImages = Array.from(sanitizedSvg.querySelectorAll('image'));
        for (let j = 0; j < linkedImages.length; j++) {
          const href = linkedImages[j].getAttribute('href')
            || linkedImages[j].getAttributeNS('http://www.w3.org/1999/xlink', 'href')
            || '';
          if (href && !href.startsWith('data:') && !href.startsWith('http')) {
            linkedImages[j].remove();
          }
        }

        // Extract "GALLERY N" number labels into a separate top-level group
        // so they render independently of gallery group visibility/opacity
        const labelLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        labelLayer.setAttribute('id', 'gallery-number-labels');
        const labelGalIds = Object.keys(galleryNumberLabelClasses);
        for (let li = 0; li < labelGalIds.length; li++) {
          const cls = galleryNumberLabelClasses[labelGalIds[li]];
          const firstPath = sanitizedSvg.querySelector('.' + cls);
          if (!firstPath || !firstPath.parentElement) continue;
          const parentG = firstPath.parentElement;
          if (parentG.tagName.toLowerCase() !== 'g' || parentG.id) continue;
          const sameClassCount = parentG.querySelectorAll('.' + cls).length;
          if (sameClassCount >= 7) {
            parentG.setAttribute('data-gallery-label', labelGalIds[li]);
            labelLayer.appendChild(parentG);
          }
        }
        sanitizedSvg.appendChild(labelLayer);

        stampEditorIds(sanitizedSvg);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        console.error('Failed to load museum map SVG:', err);
      });

    return function cleanup() {
      controller.abort();
    };
  }, []);

  // Reset showPaths when leaving businesses category
  useEffect(function resetPaths() {
    if (viewState.activeCategoryId !== 'businesses') {
      setShowPaths(false);
    }
  }, [viewState.activeCategoryId]);

  // Toggle route paths layer visibility
  useEffect(function toggleRoutePaths() {
    const container = svgContainerRef.current;
    if (!container) return;
    const showDisplay = showPaths ? 'block' : 'none';
    const routeLayer = container.querySelector('#Layer_21') as HTMLElement | null;
    if (routeLayer) {
      routeLayer.style.display = showDisplay;
    }
    const extraLayers = container.querySelectorAll('[data-route-extra]');
    for (let ei = 0; ei < extraLayers.length; ei++) {
      (extraLayers[ei] as HTMLElement).style.display = showDisplay;
    }
  }, [showPaths]);

  // Compute POI layer rectangle to match SVG xMidYMid slice rendering
  useEffect(function computePoiRect() {
    if (!svgViewBox) return;
    const vbW = svgViewBox.w;
    const vbH = svgViewBox.h;

    function updateRect() {
      const cW = window.innerWidth;
      const cH = window.innerHeight;
      const scale = Math.max(cW / vbW, cH / vbH);
      const w = vbW * scale;
      const h = vbH * scale;
      setPoiLayerRect({
        w: w,
        h: h,
        l: (cW - w) / 2,
        t: (cH - h) / 2,
      });
    }

    updateRect();
    window.addEventListener('resize', updateRect);
    return function cleanup() {
      window.removeEventListener('resize', updateRect);
    };
  }, [svgViewBox]);

  // Data-driven gallery color states from editorConfig.json
  useEffect(() => {
    const svgContainer = svgContainerRef.current;
    if (!svgContainer) return;

    const layer1 = svgContainer.querySelector('#Layer_1-2') as HTMLElement | null;
    const outlineGroup = svgContainer.querySelector('#outline') as HTMLElement | null;

    const isZoomed = viewState.screen === 'category-view' || viewState.screen === 'gallery-view';

    if (isZoomed) {
      if (layer1) {
        layer1.style.opacity = '0';
        layer1.style.pointerEvents = 'none';
        layer1.style.filter = '';
      }

      if (outlineGroup) {
        outlineGroup.style.opacity = '1';
      }

      for (let i = 0; i < galleries.length; i++) {
        const gallery = galleries[i];
        const stateName = getStateName(gallery.id, gallery.categoryId, viewState, showPaths);
        const colorConfig = editorConfig.colorStates[gallery.id as keyof typeof editorConfig.colorStates];
        const stateConfig = colorConfig ? colorConfig[stateName as keyof typeof colorConfig] : null;

        const el = svgContainer.querySelector('#' + gallery.svgGroupId) as HTMLElement | null;
        if (!el) continue;

        if (stateConfig) {
          if (stateConfig.visibility === 'hidden') {
            el.style.visibility = 'hidden';
            el.style.pointerEvents = 'none';
            el.style.filter = 'none';
            const textGroupEl = gallery.textGroupId ? svgContainer.querySelector('#' + gallery.textGroupId) as HTMLElement | null : null;
            if (textGroupEl) {
              textGroupEl.style.visibility = 'visible';
            }
          } else {
            el.style.visibility = '';
            el.style.opacity = String(stateConfig.opacity);
            el.style.pointerEvents = '';
            el.style.filter = 'none';
          }

          if (stateConfig.visibility === 'visible') {
            const childGroups = el.querySelectorAll('g');
            for (let cg = 0; cg < childGroups.length; cg++) {
              (childGroups[cg] as unknown as HTMLElement).style.visibility = '';
              if (stateConfig.fillOverride || stateConfig.elementFills) {
                (childGroups[cg] as unknown as HTMLElement).style.opacity = '1';
              } else {
                (childGroups[cg] as unknown as HTMLElement).style.opacity = '';
              }
            }
          }

          if (stateConfig.fillOverride) {
            const fills = el.querySelectorAll('path, polygon, rect, line, polyline, circle');
            if (stateConfig.fillOverride === 'transparent') {
              for (let f = 0; f < fills.length; f++) {
                (fills[f] as HTMLElement).style.display = 'none';
                (fills[f] as HTMLElement).style.fill = '';
                (fills[f] as HTMLElement).style.opacity = '';
              }
            } else {
              for (let f = 0; f < fills.length; f++) {
                if (getPatternFillId(fills[f])) continue;
                // Dot textures (st96): keep original fill, dim with opacity
                // Grid lines (st39): keep fill:none, don't make visible
                if (fills[f].classList.contains('st96') && stateName === 'gallery_inactive') {
                  (fills[f] as HTMLElement).style.display = '';
                  (fills[f] as HTMLElement).style.fill = '';
                  (fills[f] as HTMLElement).style.opacity = '0.47';
                  continue;
                }
                if (fills[f].classList.contains('st39')) continue;
                (fills[f] as HTMLElement).style.display = '';
                (fills[f] as HTMLElement).style.fill = stateConfig.fillOverride;
                (fills[f] as HTMLElement).style.opacity = '1';
              }
            }
          } else {
            const clears = el.querySelectorAll('path, polygon, rect, line, polyline, circle');
            for (let c = 0; c < clears.length; c++) {
              (clears[c] as HTMLElement).style.fill = '';
              (clears[c] as HTMLElement).style.display = '';
              (clears[c] as HTMLElement).style.opacity = '';
            }
          }

          if (stateConfig.elementFills) {
            const efKeys = Object.keys(stateConfig.elementFills);
            for (let ef = 0; ef < efKeys.length; ef++) {
              let efEl = findElementByEditorId(el, efKeys[ef]);
              if (!efEl) efEl = findElementByEditorId(svgContainer, efKeys[ef]);
              if (efEl) {
                if (stateConfig.elementFills[efKeys[ef]] === 'transparent') {
                  (efEl as HTMLElement).style.display = 'none';
                  (efEl as HTMLElement).style.fill = '';
                  (efEl as HTMLElement).style.opacity = '';
                } else {
                  const tinted = applyTintedPatternFill(
                    svgContainer, efEl, stateConfig.elementFills[efKeys[ef]],
                    gallery.id + '_' + stateName
                  );
                  if (!tinted) {
                    (efEl as HTMLElement).style.display = '';
                    (efEl as HTMLElement).style.fill = stateConfig.elementFills[efKeys[ef]];
                    (efEl as HTMLElement).style.opacity = '1';
                  }
                }
              }
            }
          }

          const textGroup = gallery.textGroupId ? svgContainer.querySelector('#' + gallery.textGroupId) as HTMLElement | null : null;
          if (textGroup) {
            textGroup.style.visibility = stateConfig.textVisibility === 'hidden' ? 'hidden' : 'visible';
            textGroup.style.pointerEvents = stateConfig.textVisibility === 'hidden' ? 'none' : '';
            const textChildren = textGroup.querySelectorAll('path, text');
            if (stateConfig.textFill) {
              for (let tp = 0; tp < textChildren.length; tp++) {
                (textChildren[tp] as unknown as HTMLElement).style.fill = stateConfig.textFill;
              }
            } else {
              for (let rtp = 0; rtp < textChildren.length; rtp++) {
                (textChildren[rtp] as unknown as HTMLElement).style.fill = '';
              }
            }
          }
        }
      }

      // Re-apply elementFills LAST for active galleries
      if (viewState.screen === 'category-view' && viewState.activeCategoryId && !showPaths) {
        const activeCat = categoriesById[viewState.activeCategoryId];
        if (activeCat) {
          const catGalleryIds = activeCat.galleryIds.map((id) => { return id as string; });
          applySharedElementFills(svgContainer, catGalleryIds, null);
        }
      }

      if (viewState.screen === 'gallery-view' && viewState.activeGalleryId && viewState.activeCategoryId && !showPaths) {
        const galActiveCat = categoriesById[viewState.activeCategoryId];
        if (galActiveCat) {
          const galCatIds = galActiveCat.galleryIds.map((id) => { return id as string; });
          applySharedElementFills(svgContainer, galCatIds, viewState.activeGalleryId);
        }
      }

      // Fade out structural groups
      for (let s = 0; s < structuralGroupIds.length; s++) {
        if (structuralGroupIds[s] === 'gallery_people_garden'
          && viewState.activeCategoryId === 'origin') {
          const pgEl = svgContainer.querySelector('#gallery_people_garden') as HTMLElement | null;
          if (pgEl) {
            pgEl.style.opacity = '1';
            pgEl.style.pointerEvents = '';
            pgEl.style.filter = 'none';
          }
          continue;
        }
        const sEl = svgContainer.querySelector('#' + structuralGroupIds[s]) as HTMLElement | null;
        if (!sEl) continue;
        sEl.style.opacity = '0';
        sEl.style.pointerEvents = 'none';
      }

      for (let a = 0; a < auxiliaryGroupIds.length; a++) {
        const auxEl = svgContainer.querySelector('#' + auxiliaryGroupIds[a]) as HTMLElement | null;
        if (!auxEl) continue;
        auxEl.style.opacity = '0';
        auxEl.style.pointerEvents = 'none';
      }
    } else {
      // Reset everything to normal (screensaver / categories)
      if (layer1) {
        layer1.style.opacity = '';
        layer1.style.pointerEvents = '';
        layer1.style.filter = '';
      }

      if (outlineGroup) {
        outlineGroup.style.opacity = '0';
      }

      for (let gi = 0; gi < galleries.length; gi++) {
        const gEl = svgContainer.querySelector('#' + galleries[gi].svgGroupId) as HTMLElement | null;
        if (!gEl) continue;
        gEl.style.visibility = '';
        gEl.style.opacity = '';
        gEl.style.pointerEvents = '';
        gEl.style.filter = '';

        const tEl = galleries[gi].textGroupId ? svgContainer.querySelector('#' + galleries[gi].textGroupId) as HTMLElement | null : null;
        if (tEl) {
          tEl.style.visibility = '';
          tEl.style.opacity = '';
          tEl.style.pointerEvents = '';
          const resetTextChildren = tEl.querySelectorAll('path, text');
          for (let rp = 0; rp < resetTextChildren.length; rp++) {
            (resetTextChildren[rp] as unknown as HTMLElement).style.fill = '';
          }
        }

        const resetChildGroups = gEl.querySelectorAll('g');
        for (let rcg = 0; rcg < resetChildGroups.length; rcg++) {
          (resetChildGroups[rcg] as unknown as HTMLElement).style.visibility = '';
          (resetChildGroups[rcg] as unknown as HTMLElement).style.opacity = '';
          (resetChildGroups[rcg] as unknown as HTMLElement).style.pointerEvents = '';
        }

        const resetFills = gEl.querySelectorAll('path, polygon, rect, line, polyline, circle');
        for (let rf = 0; rf < resetFills.length; rf++) {
          (resetFills[rf] as HTMLElement).style.fill = '';
          (resetFills[rf] as HTMLElement).style.display = '';
          (resetFills[rf] as HTMLElement).style.visibility = '';
        }
      }

      const outlineResetGroup = svgContainer.querySelector('#outline');
      if (outlineResetGroup) {
        const outlineShapes = outlineResetGroup.querySelectorAll('path, polygon, rect, line, polyline, circle');
        for (let oi = 0; oi < outlineShapes.length; oi++) {
          (outlineShapes[oi] as HTMLElement).style.fill = '';
          (outlineShapes[oi] as HTMLElement).style.display = '';
          (outlineShapes[oi] as HTMLElement).style.stroke = '';
        }
      }

      for (let si = 0; si < structuralGroupIds.length; si++) {
        const rsEl = svgContainer.querySelector('#' + structuralGroupIds[si]) as HTMLElement | null;
        if (!rsEl) continue;
        rsEl.style.opacity = '';
        rsEl.style.pointerEvents = '';
        rsEl.style.filter = '';
      }

      for (let ai = 0; ai < auxiliaryGroupIds.length; ai++) {
        const raEl = svgContainer.querySelector('#' + auxiliaryGroupIds[ai]) as HTMLElement | null;
        if (!raEl) continue;
        raEl.style.opacity = '';
        raEl.style.pointerEvents = '';
      }
    }

    // Style "GALLERY N" number labels independently of gallery groups
    // States: gallery_active → white | gallery_inactive → original, 47% opacity
    //         category_active → original | category_inactive → #c0c0c0
    const numberLabels = svgContainer.querySelector('#gallery-number-labels');
    if (numberLabels) {
      const labelGroups = numberLabels.querySelectorAll('[data-gallery-label]');
      for (let lg = 0; lg < labelGroups.length; lg++) {
        const labelEl = labelGroups[lg] as HTMLElement;
        const galId = labelEl.getAttribute('data-gallery-label') || '';
        const gal = galleriesById[galId];
        if (!gal) continue;
        const paths = labelEl.querySelectorAll('path');
        if (isZoomed) {
          labelEl.style.visibility = 'visible';
          let fill = '';
          let opacity = '1';
          if (viewState.activeGalleryId) {
            // Gallery view
            if (galId === viewState.activeGalleryId) {
              fill = '#ffffff';
            } else if (gal.categoryId === viewState.activeCategoryId) {
              opacity = '0.47';
            } else {
              fill = '#c0c0c0';
            }
          } else if (viewState.activeCategoryId) {
            // Category view
            if (gal.categoryId !== viewState.activeCategoryId) {
              fill = '#c0c0c0';
            }
          }
          labelEl.style.opacity = opacity;
          for (let p = 0; p < paths.length; p++) {
            (paths[p] as unknown as HTMLElement).style.fill = fill;
          }
        } else {
          labelEl.style.visibility = '';
          labelEl.style.opacity = '';
          for (let p = 0; p < paths.length; p++) {
            (paths[p] as unknown as HTMLElement).style.fill = '';
          }
        }
      }
    }
  }, [viewState.screen, viewState.activeCategoryId, viewState.activeGalleryId, showPaths]);

  // Hand hint: flash gallery to gallery_active color during simulated tap
  const flashCatRef = useRef<{ catGalleryIds: string[] } | null>(null);
  useEffect(function handleGalleryFlash() {
    const flashId = handHint.flashGalleryId;

    if (!flashId) {
      const prev = flashCatRef.current;
      if (prev) {
        flashCatRef.current = null;
        const sc = svgContainerRef.current;
        if (sc) {
          for (let ri = 0; ri < prev.catGalleryIds.length; ri++) {
            applyColorStateToGallery(sc, prev.catGalleryIds[ri], 'category_active');
          }
          applySharedElementFills(sc, prev.catGalleryIds, null);
        }
      }
      return;
    }

    const svgContainer = svgContainerRef.current;
    if (!svgContainer) return;

    const flashGallery = galleriesById[flashId];
    if (!flashGallery) return;
    const cat = categoriesById[flashGallery.categoryId];
    if (!cat) return;

    const catGalleryIds = cat.galleryIds.map((id) => { return id as string; });
    flashCatRef.current = { catGalleryIds: catGalleryIds };

    for (let si = 0; si < catGalleryIds.length; si++) {
      const sibState = catGalleryIds[si] === flashId ? 'gallery_active' : 'gallery_inactive';
      applyColorStateToGallery(svgContainer, catGalleryIds[si], sibState);
    }

    applySharedElementFills(svgContainer, catGalleryIds, flashId);
  }, [handHint.flashGalleryId]);

  // Handle gallery press in category-view
  function handleGalleryDown(e: React.PointerEvent) {
    if (viewState.screen !== 'category-view' && viewState.screen !== 'categories') return;

    const target = e.target as Element;
    let current: Element | null = target;
    const container = svgContainerRef.current;

    while (current && current !== container) {
      if (current.id) {
        const matchedGallery = galleries.find((g) => { return g.svgGroupId === current!.id; });
        if (matchedGallery) {
          if (viewState.screen === 'categories' && onSelectCategory) {
            onSelectCategory(matchedGallery.categoryId as CategoryId);
          } else if (viewState.screen === 'category-view' && matchedGallery.categoryId === viewState.activeCategoryId && onSelectGallery) {
            onSelectGallery(matchedGallery.id);
          }
          return;
        }
      }
      current = current.parentElement;
    }
  }

  // Handle pointer up anywhere on map
  function handleMapPointerUp() {
    if (viewState.screen === 'gallery-view' && onDeselectGallery) {
      onDeselectGallery();
    }
  }

  // Render POI markers from editorConfig (hide when route paths are shown)
  const poisForCurrentView = showPaths ? [] : editorConfig.pois.filter((poi) => {
    if (viewState.screen === 'gallery-view' && viewState.activeGalleryId) {
      return poi.galleryId === viewState.activeGalleryId;
    }
    if (viewState.screen === 'category-view' && viewState.activeCategoryId) {
      const category = categoriesById[viewState.activeCategoryId];
      return category ? category.galleryIds.indexOf(poi.galleryId as GalleryId) !== -1 : false;
    }
    return false;
  });

  return (
    <div className="museum-map" data-screen={viewState.screen} onPointerUp={handleMapPointerUp}>
      <img className="museum-map__bg-layer" src="/display/templates/custom08/elements/base-map-background.svg" alt="" />
      <div
        className="museum-map__transform-layer"
        style={{ transform }}
      >
        <div
          className="museum-map__svg-container"
          ref={svgContainerRef}
          onPointerDown={handleGalleryDown}
        />
        {/* POI markers rendered inside transform layer */}
        {poisForCurrentView.length > 0 && poiLayerRect && (
          <div
            className="museum-map__poi-layer"
            style={{
              width: poiLayerRect.w + 'px',
              height: poiLayerRect.h + 'px',
              left: poiLayerRect.l + 'px',
              top: poiLayerRect.t + 'px',
            }}
          >
            {poisForCurrentView.map((poi) => {
              const isGalleryView = viewState.screen === 'gallery-view'
                || (handHint.flashGalleryId != null && poi.galleryId === handHint.flashGalleryId);
              const showPhoto = isGalleryView || tappedPoiId === poi.id;
              return (
                <div
                  key={poi.id}
                  className={'museum-map__poi' + (isGalleryView ? ' museum-map__poi--gallery-view' : '')}
                  style={{
                    left: poi.positionX + '%',
                    top: poi.positionY + '%',
                  }}
                  title={poi.title}
                  onPointerUp={!isGalleryView ? () => {
                    if (tappedPoiTimerRef.current) clearTimeout(tappedPoiTimerRef.current);
                    setTappedPoiId(poi.id);
                    tappedPoiTimerRef.current = setTimeout(() => setTappedPoiId(null), 10000);
                  } : undefined}
                >
                  {/* Photo card — shows in gallery-view or when POI is tapped in category-view */}
                  {showPhoto && poi.imageUrl && (
                    <div className={`museum-map__poi-photo-card museum-map__poi-photo-card--${poi.photoPosition || 'top'}`}>
                      <img
                        className="museum-map__poi-photo"
                        src={poi.imageUrl}
                        alt={poi.title}
                        draggable={false}
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                      />
                    </div>
                  )}
                  {isGalleryView ? (
                    <svg className="museum-map__poi-pin" viewBox="0 0 52 62" width="19" height="23">
                      <path
                        d="M49.96,25.97c0,13.25-23.98,34.13-23.98,34.13,2.17.24-23.98-20.89-23.98-34.13,0-13.25,10.74-23.98,23.98-23.98,13.25,0,23.98,10.74,23.98,23.98Z"
                        fill={poi.iconColor}
                      />
                      <polygon fill="#fffdfd" points="26.04 8.77 30.52 20.1 42.5 20.89 33.33 28.72 36.34 40.58 25.94 34.06 15.61 40.58 18.58 28.71 9.45 20.89 21.43 20.1 26.04 8.77" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 80 80" width="24" height="24">
                      <circle cx="40" cy="40" r="38" fill={poi.iconColor} />
                      <polygon fill="#fffdfd" points="40 12.75 47.1 30.7 66.08 31.95 51.56 44.37 56.33 63.16 39.85 52.83 23.47 63.16 28.18 44.34 13.72 31.95 32.7 30.7 40 12.75" />
                    </svg>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* "You Are Here" pin marker -- visible only for businesses category */}
        {poiLayerRect && viewState.activeCategoryId === 'businesses' && (
          <div
            className="museum-map__poi-layer"
            style={{
              width: poiLayerRect.w + 'px',
              height: poiLayerRect.h + 'px',
              left: poiLayerRect.l + 'px',
              top: poiLayerRect.t + 'px',
              pointerEvents: 'none',
            }}
          >
            <img
              className="museum-map__you-are-here"
              src="/display/templates/custom08/elements/map-pin-marker.svg"
              alt="You are here"
              draggable={false}
              onPointerDown={() => { setShowPaths(true); }}
              onPointerUp={() => { setShowPaths(false); }}
              onPointerLeave={() => { setShowPaths(false); }}
              onPointerCancel={() => { setShowPaths(false); }}
              style={{
                position: 'absolute',
                left: youAreHerePosition.x + '%',
                top: youAreHerePosition.y + '%',
                width: '40px',
                height: '32px',
                transform: 'translate(-50%, -100%)',
                pointerEvents: 'auto',
                cursor: 'pointer',
                zIndex: -1,
              }}
            />
          </div>
        )}

        {/* Hand hint animation — disabled */}
      </div>
    </div>
  );
}
