import React, { useEffect, useRef, useState } from 'react';
import type { PlaylistItem } from '@/lib/types';
import { getMediaType } from '@/lib/mediaType';
import { wipro } from '@/lib/wiproTheme';
import { ScrollableDocument } from './ScrollableDocument';

// ==========================================
// MediaStage — c-av02 carousel look
//   White stage, media shown 'contain' with a 34px inset, and the item's
//   caption below it (black, 22px). Progress + video transport are kept (app06
//   functionality) but styled minimal/dark to suit the white stage. PDFs/TIFFs
//   render scrollable in the media area with a small dark dot scroller.
// ==========================================

const INK = wipro.indigo;
const TRACK = 'rgba(0,0,0,0.14)';
const INSET = 16;

// Body = General Sans, heading (caption title) = Cabinet Grotesk. Applied via
// the --app-font-family CSS var because the global `* { font-family … !important }`
// rule would otherwise override an inline fontFamily.
const FONT_BODY = "'General Sans', system-ui, -apple-system, sans-serif";
const FONT_HEADING = "'Cabinet Grotesk', system-ui, -apple-system, sans-serif";

function categoryFromItem(item: PlaylistItem): string {
  const c = ((item.metadata || {}) as Record<string, unknown>).category;
  return typeof c === 'string' && c.trim() ? c.trim() : '';
}

interface MediaStageProps {
  item: PlaylistItem | null;
  mode: 'attract' | 'browse';
  backgroundColor: string;
  imageDurationSec: number;
  documentScrollSpeed?: number;
  audioEnabled?: boolean;
  reducedMotion: boolean;
  onComplete: () => void;
}

function fmtTime(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m + ':' + (sec < 10 ? '0' : '') + sec;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// Caption is the admin-entered per-item caption only (config.caption). No
// filename fallback — items without a caption simply show none.
function captionFromItem(item: PlaylistItem): string {
  const cap = ((item.metadata || {}) as Record<string, unknown>).caption;
  return typeof cap === 'string' ? cap.trim() : '';
}

export function MediaStage(props: MediaStageProps) {
  const { item, mode, backgroundColor, imageDurationSec, audioEnabled } = props;
  const mediaType = item ? getMediaType(item) : 'image';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const curTimeRef = useRef<HTMLSpanElement | null>(null);
  const remTimeRef = useRef<HTMLSpanElement | null>(null);
  const durTimeRef = useRef<HTMLSpanElement | null>(null);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);

  // Image auto-scroll (attract): tall images pan top→bottom before advancing.
  const imgScrollRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  // null = not measured yet; true = image is long → scroll it; false = it fits.
  const [imgScroll, setImgScroll] = useState<boolean | null>(null);

  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;

  const [isPlaying, setIsPlaying] = useState(true);

  // Decide fit-vs-scroll once the image's natural size is known. An image that
  // is meaningfully taller than the stage (e.g. a document scan, a long strip)
  // is shown full-width and scrolled; anything else is fit ('contain').
  const measureImg = () => {
    const el = imgScrollRef.current;
    const img = imgRef.current;
    if (!el || !img || !img.naturalWidth || !el.clientWidth) { setImgScroll(false); return; }
    const stageAspect = el.clientHeight / el.clientWidth;
    const imgAspect = img.naturalHeight / img.naturalWidth;
    setImgScroll(imgAspect > stageAspect * 1.3);
  };

  // Reset the fit/scroll decision whenever the image (or mode) changes, then
  // re-measure if the new image is already decoded (cached → no load event).
  useEffect(() => {
    if (mediaType !== 'image') return;
    setImgScroll(null);
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      const id = requestAnimationFrame(measureImg);
      return () => cancelAnimationFrame(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, mediaType, mode]);

  // ─── Image (attract): long → auto-scroll to end, fits → timed hold; then advance ─
  useEffect(() => {
    if (!item || mediaType !== 'image' || mode !== 'attract' || imgScroll === null) return;
    const el = imgScrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    if (fillRef.current) fillRef.current.style.width = '0%';

    const dur = Math.max(0.5, imageDurationSec) * 1000;
    const speed = props.documentScrollSpeed && props.documentScrollSpeed > 0 ? props.documentScrollSpeed : 48;
    const setFill = (p: number) => {
      if (fillRef.current) fillRef.current.style.width = (clamp(p, 0, 1) * 100).toFixed(2) + '%';
    };

    let raf = 0;
    let last: number | null = null;
    let startFit: number | null = null;
    let bottomHoldUntil = 0;

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const max = el.scrollHeight - el.clientHeight;
      if (imgScroll && max > 8) {
        // Long image → pan down at a steady speed, hold at the bottom, advance.
        if (last === null) { last = t; return; }
        const dt = (t - last) / 1000;
        last = t;
        if (t < bottomHoldUntil) return;
        let next = el.scrollTop + speed * dt;
        if (next >= max) {
          if (bottomHoldUntil === 0) { next = max; bottomHoldUntil = t + 1500; }
          else { cancelAnimationFrame(raf); onCompleteRef.current(); return; }
        }
        el.scrollTop = next;
        setFill(next / max);
      } else {
        // Fits on screen → timed progress, then advance.
        if (startFit === null) startFit = t;
        const p = (t - startFit) / dur;
        setFill(p);
        if (p >= 1) { cancelAnimationFrame(raf); onCompleteRef.current(); return; }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, mediaType, mode, imageDurationSec, imgScroll]);

  // ─── Video: progress fill + time labels ──────────────────────────────────
  useEffect(() => {
    if (!item || mediaType !== 'video') return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && v.duration > 0) {
        const p = v.currentTime / v.duration;
        if (fillRef.current) fillRef.current.style.width = (p * 100).toFixed(2) + '%';
        if (curTimeRef.current) curTimeRef.current.textContent = fmtTime(v.currentTime);
        if (remTimeRef.current) remTimeRef.current.textContent = '-' + fmtTime(v.duration - v.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [item?.id, mediaType]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = mode === 'attract' ? true : !audioEnabled;
  }, [mode, audioEnabled, item?.id]);

  const handleLoadedData = () => {
    const v = videoRef.current;
    if (durTimeRef.current && v && v.duration > 0) durTimeRef.current.textContent = fmtTime(v.duration);
  };

  const handleEnded = () => {
    if (mode === 'attract') onCompleteRef.current();
    else setIsPlaying(false);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const seekToPointer = (clientX: number) => {
    const v = videoRef.current;
    const track = scrubTrackRef.current;
    if (!v || !track || !(v.duration > 0)) return;
    const rect = track.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    v.currentTime = ratio * v.duration;
    if (fillRef.current) fillRef.current.style.width = (ratio * 100).toFixed(2) + '%';
  };
  const onScrubDown = (e: React.PointerEvent) => {
    scrubbingRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    seekToPointer(e.clientX);
  };
  const onScrubMove = (e: React.PointerEvent) => { if (scrubbingRef.current) seekToPointer(e.clientX); };
  const onScrubUp = () => { scrubbingRef.current = false; };

  // ─── Styles ──────────────────────────────────────────────────────────────
  const colStyle: React.CSSProperties = {
    position: 'relative', width: '100%', height: '100%', boxSizing: 'border-box',
    padding: INSET + 'px', backgroundColor, display: 'flex', flexDirection: 'column',
  };
  const mediaAreaStyle: React.CSSProperties = {
    flex: 1, minHeight: 0, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  const mediaStyle: React.CSSProperties = {
    maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', userSelect: 'none',
  };
  // Image host: fitting images stay centred ('contain'); long images render
  // full-width so they can scroll. Attract drives the scroll; browse lets the
  // visitor pan a long image by touch.
  const imgScrollStyle: React.CSSProperties = {
    width: '100%', height: '100%',
    overflowY: mode === 'attract' ? 'hidden' : 'auto',
    overflowX: 'hidden',
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center',
    WebkitOverflowScrolling: 'touch',
    touchAction: mode === 'attract' ? 'none' : 'pan-y',
  };
  const imgStyle: React.CSSProperties = imgScroll
    ? { width: '100%', height: 'auto', display: 'block', userSelect: 'none' }
    : mediaStyle;
  const captionWrapStyle: React.CSSProperties = {
    flexShrink: 0, marginTop: 14, display: 'flex', flexDirection: 'column', gap: 5,
  };
  const eyebrowStyle: React.CSSProperties = {
    ['--app-font-family' as any]: FONT_BODY,
    color: wipro.panelMuted, fontSize: 12, fontWeight: 600,
    letterSpacing: '0.16em', textTransform: 'uppercase', textAlign: 'left',
  };
  const captionTitleStyle: React.CSSProperties = {
    ['--app-font-family' as any]: FONT_HEADING,
    color: wipro.indigo, fontSize: 26, fontWeight: 600, lineHeight: 1.18,
    letterSpacing: '-0.01em', textAlign: 'left', overflowWrap: 'anywhere', wordBreak: 'break-word',
    overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as any,
  };
  if (!item) {
    return <div style={{ ...colStyle, alignItems: 'center', justifyContent: 'center', color: '#666' }}>No media available</div>;
  }

  const caption = captionFromItem(item);
  const eyebrow = categoryFromItem(item);

  // Attract: thin dark progress bar at the bottom of the media area.
  const attractBar = mode === 'attract' && (mediaType === 'image' || mediaType === 'video') && (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 4, pointerEvents: 'none' }}>
      {mediaType === 'video' && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 4px 6px', fontSize: '13px', fontWeight: 600, color: '#3f3f46', fontVariantNumeric: 'tabular-nums' }}>
          <span ref={remTimeRef}>-0:00</span>
        </div>
      )}
      <div style={{ height: '3px', width: '100%', backgroundColor: TRACK, borderRadius: '999px', overflow: 'hidden' }}>
        <div ref={fillRef} style={{ height: '100%', width: '0%', backgroundColor: INK }} />
      </div>
    </div>
  );

  // Browse video: minimal dark transport.
  const videoControls = mode === 'browse' && mediaType === 'video' && (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 4, display: 'flex', alignItems: 'center', gap: '14px', padding: '14px 6px 6px' }}>
      <button aria-label={isPlaying ? 'Pause' : 'Play'} onClick={togglePlay} style={{
        width: '48px', height: '48px', flexShrink: 0, borderRadius: '999px', border: '1px solid rgba(0,0,0,0.2)',
        backgroundColor: 'rgba(0,0,0,0.06)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
      }}>
        {isPlaying ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8 5.5v13l11-6.5z" /></svg>
        )}
      </button>
      <div ref={scrubTrackRef} onPointerDown={onScrubDown} onPointerMove={onScrubMove} onPointerUp={onScrubUp} onPointerCancel={onScrubUp}
        style={{ flex: '1 1 auto', height: '24px', display: 'flex', alignItems: 'center', cursor: 'pointer', touchAction: 'none' }}>
        <div style={{ position: 'relative', width: '100%', height: '5px', borderRadius: '999px', backgroundColor: TRACK }}>
          <div ref={fillRef} style={{ height: '100%', width: '0%', borderRadius: '999px', backgroundColor: INK }} />
        </div>
      </div>
      <div style={{ flexShrink: 0, color: '#3f3f46', fontSize: '14px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', minWidth: '90px', textAlign: 'right' }}>
        <span ref={curTimeRef}>0:00</span> / <span ref={durTimeRef}>0:00</span>
      </div>
    </div>
  );

  // Attract auto-scrolls the document to the end (then advances); browse lets the
  // visitor scroll it. scrollSpeed 0 in browse disables auto-scroll.
  const docSpeed = props.documentScrollSpeed && props.documentScrollSpeed > 0 ? props.documentScrollSpeed : 40;

  const mediaArea =
    mediaType === 'pdf' || mediaType === 'tiff' ? (
      <ScrollableDocument
        key={item.id}
        url={item.url}
        kind={mediaType}
        backgroundColor="#fff"
        mode={mode}
        scrollSpeed={mode === 'attract' ? docSpeed : 0}
        onComplete={props.onComplete}
        showRail={false}
      />
    ) : (
      <>
        {mediaType === 'video' ? (
          <video
            key={item.id}
            ref={videoRef}
            src={item.url}
            autoPlay
            playsInline
            loop={false}
            style={mediaStyle}
            onLoadedData={handleLoadedData}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={handleEnded}
          />
        ) : (
          <div ref={imgScrollRef} style={imgScrollStyle}>
            <img
              key={item.id}
              ref={imgRef}
              src={item.url}
              alt=""
              draggable={false}
              onLoad={measureImg}
              onError={() => setImgScroll(false)}
              style={imgStyle}
            />
          </div>
        )}
        {attractBar}
        {videoControls}
      </>
    );

  return (
    <div style={colStyle}>
      <div style={mediaAreaStyle}>{mediaArea}</div>
      {(eyebrow || caption) && (
        <div style={captionWrapStyle}>
          {eyebrow && <div style={eyebrowStyle}>{eyebrow}</div>}
          {caption && <div style={captionTitleStyle}>{caption}</div>}
        </div>
      )}
    </div>
  );
}
