import React, { useEffect, useRef, useState } from 'react';
import type { PlaylistItem } from '@/lib/types';
import { getMediaType } from '@/lib/mediaType';
import { wipro } from '@/lib/wiproTheme';
import { ScrollableDocument } from './ScrollableDocument';

// ==========================================
// MediaStage — c-av02 carousel look
//   White stage, media shown 'contain' with a small inset, and the item's admin
//   caption below it. No progress bar, no video transport, no time readouts:
//   images auto-advance in attract (long images auto-scroll to the end first),
//   videos autoplay (loop in browse, advance on end in attract), PDFs/TIFFs
//   render scrollable in the media area.
// ==========================================

// Breathing room around the media, matching the document reader's page padding
// (28px) so a still, a clip and a PDF are all framed the same way on the stage.
const INSET = 28;
// Rounded corners on the framed media — only when it IS framed; a full-bleed
// stage keeps square corners against the screen edge.
const MEDIA_RADIUS = 10;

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
  /** True when the attract playlist has a single item — loop the video in place
   *  instead of reloading it every cycle (avoids a black-flash restart). */
  videoLoop?: boolean;
  reducedMotion: boolean;
  onComplete: () => void;
  /** Drop the stage inset and render media edge-to-edge. Default keeps the
   *  c-av02 carousel inset so existing templates are unaffected. */
  fullBleed?: boolean;
  /** Fill the stage like video does instead of letterboxing stills. Only
   *  meaningful with fullBleed. */
  fillImages?: boolean;
  /** Hide the caption block (a full-bleed stage has nowhere to put it). */
  hideCaption?: boolean;
  /** Ground for the document reader; defaults to white as before. */
  documentBackgroundColor?: string;
  /** Disable auto-scrolling & pan-scrolling for tall images, showing them static 'contain'. */
  disableImageScroll?: boolean;
  /** Extra px of breathing room above the caption block, pushing it further down
   *  the stage. Defaults to 0 so existing templates keep the 14px gap. */
  captionOffset?: number;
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

  // Image auto-scroll (attract): tall images pan top→bottom before advancing.
  const imgScrollRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  // null = not measured yet; true = image is long → scroll it; false = it fits.
  const [imgScroll, setImgScroll] = useState<boolean | null>(null);

  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;

  // Decide fit-vs-scroll once the image's natural size is known. An image that
  // is meaningfully taller than the stage (e.g. a document scan, a long strip)
  // is shown full-width and scrolled; anything else is fit ('contain').
  //
  // The 1.6x margin keeps ordinary portrait photography on the fit path: on a
  // 16:9 wall a 3:2 portrait shot measures ~0.73 against a 0.73 threshold at
  // 1.3x, so it sat exactly on the boundary and could pan on one screen while
  // fitting on another. Document scans (~1.3-1.4 aspect) still clear 0.9 by a
  // wide margin and pan as intended.
  const SCROLL_ASPECT_MARGIN = 1.6;
  const measureImg = () => {
    if (props.disableImageScroll) {
      setImgScroll(false);
      return;
    }
    const el = imgScrollRef.current;
    const img = imgRef.current;
    if (!el || !img || !img.naturalWidth || !el.clientWidth) { setImgScroll(false); return; }
    const stageAspect = el.clientHeight / el.clientWidth;
    const imgAspect = img.naturalHeight / img.naturalWidth;
    setImgScroll(imgAspect > stageAspect * SCROLL_ASPECT_MARGIN);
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

    const dur = Math.max(0.5, imageDurationSec) * 1000;
    const speed = props.documentScrollSpeed && props.documentScrollSpeed > 0 ? props.documentScrollSpeed : 48;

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
      } else {
        // Fits on screen → hold for the duration, then advance.
        if (startFit === null) startFit = t;
        if (t - startFit >= dur) { cancelAnimationFrame(raf); onCompleteRef.current(); return; }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, mediaType, mode, imageDurationSec, imgScroll]);

  // Video playback + attract auto-advance.
  //   - Muted in attract (so autoplay is allowed); respects audioEnabled in browse.
  //   - Browse (and a single-video playlist in attract): the clip loops forever
  //     and never auto-advances — no reload/black-flash between loops.
  //   - Attract with siblings: advance when the clip ends. Kiosk Chrome
  //     (integrated GPU) can drop the muted 'ended' event and clips can stall or
  //     fail to decode, so the advance is guarded four ways — the 'ended' event,
  //     a 'timeupdate' near-the-end check, a progress watchdog that skips a
  //     genuinely stuck clip, and a hard cap (duration + grace, else 30s) so it
  //     can never hang.
  //   - On teardown the element is paused so its audio/last frame can't bleed
  //     into the next item.
  useEffect(() => {
    if (!item || mediaType !== 'video') return;
    const v = videoRef.current;
    if (!v) return;

    v.muted = mode === 'attract' ? true : !audioEnabled;

    // Nudge playback in case the autoplay attribute was blocked at mount.
    v.play?.().catch(() => {});

    // Browse loops via the loop attr; a single-item attract playlist also loops
    // natively (looping in place beats reloading the same clip over and over).
    // Either way there's nothing to auto-advance — just pause on the way out.
    const loops = mode !== 'attract' || props.videoLoop === true;
    if (loops) {
      return () => { try { v.pause(); } catch { /* detached on unmount */ } };
    }

    // ─── Attract: robust auto-advance ────────────────────────────────────────
    const STALL_MS = 6000; // playing but no progress this long → skip the clip
    const TICK_MS = 1000;

    let done = false;
    let cap: ReturnType<typeof setTimeout> | undefined;
    let watch: ReturnType<typeof setInterval> | undefined;
    let lastTime = -1;
    let stalledFor = 0;

    const finish = () => {
      if (done) return;
      done = true;
      if (cap) clearTimeout(cap);
      if (watch) clearInterval(watch);
      onCompleteRef.current();
    };

    const onTime = () => {
      if (v.duration && isFinite(v.duration) && v.duration > 0 && v.currentTime >= v.duration - 0.25) finish();
    };

    // Hard cap: re-armed only when the duration becomes known — NOT on every
    // 'playing', which a buffering clip fires repeatedly and would keep pushing
    // the advance back (a cause of the "plays again and again" mistiming).
    const armCap = () => {
      if (cap) clearTimeout(cap);
      const secs = v.duration && isFinite(v.duration) && v.duration > 0 ? v.duration : 30;
      cap = setTimeout(finish, secs * 1000 + 4000);
    };

    // Progress watchdog: if the clip is playing but currentTime hasn't moved for
    // STALL_MS (decode / buffer hang on the integrated GPU) skip it instead of
    // freezing on screen. Genuine progress resets the counter.
    const watchTick = () => {
      if (done) return;
      if (v.ended) { finish(); return; }
      if (v.currentTime > lastTime + 0.05) {
        lastTime = v.currentTime;
        stalledFor = 0;
      } else if (!v.paused && !v.seeking) {
        stalledFor += TICK_MS;
        if (stalledFor === TICK_MS) v.play?.().catch(() => {}); // try to unstick once
        if (stalledFor >= STALL_MS) finish();
      }
    };

    // A missing / undecodable clip: skip after a short beat so a run of bad
    // items can't spin into a tight advance loop.
    const onError = () => { if (cap) clearTimeout(cap); cap = setTimeout(finish, 800); };

    v.addEventListener('ended', finish);
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('loadedmetadata', armCap);
    v.addEventListener('durationchange', armCap);
    v.addEventListener('error', onError);
    armCap();
    watch = setInterval(watchTick, TICK_MS);

    return () => {
      v.removeEventListener('ended', finish);
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('loadedmetadata', armCap);
      v.removeEventListener('durationchange', armCap);
      v.removeEventListener('error', onError);
      if (cap) clearTimeout(cap);
      if (watch) clearInterval(watch);
      try { v.pause(); } catch { /* detached on unmount */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, mediaType, mode, audioEnabled, props.videoLoop]);

  // ─── Styles ──────────────────────────────────────────────────────────────
  const inset = props.fullBleed ? 0 : INSET;
  const colStyle: React.CSSProperties = {
    position: 'relative', width: '100%', height: '100%', boxSizing: 'border-box',
    padding: inset + 'px', backgroundColor, display: 'flex', flexDirection: 'column',
  };
  // Rounding the area itself is what curves a document, which fills its box;
  // a letterboxed still or clip is smaller than the box, so those round their
  // own element below.
  const mediaAreaStyle: React.CSSProperties = {
    flex: 1, minHeight: 0, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center',
    ...(inset ? { borderRadius: MEDIA_RADIUS, overflow: 'hidden' } : null),
  };
  const mediaStyle: React.CSSProperties = {
    maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', userSelect: 'none',
    ...(inset ? { borderRadius: MEDIA_RADIUS } : null),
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
    : props.fillImages
      // Match the video path: fill the frame so a full-bleed attract screen has
      // no letterbox bars around a still.
      ? { width: '100%', height: '100%', objectFit: 'cover', display: 'block', userSelect: 'none' }
      : mediaStyle;
  const captionWrapStyle: React.CSSProperties = {
    flexShrink: 0, marginTop: 14 + (props.captionOffset || 0),
    display: 'flex', flexDirection: 'column', gap: 5,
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

  // The overlaid variants used by the full-bleed video path: same type scale as
  // the stage caption, recoloured to stay legible on top of moving footage.
  const videoScrimStyle: React.CSSProperties = {
    position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 2,
    padding: '84px 32px 28px',
    display: 'flex', flexDirection: 'column', gap: 5,
    background: 'linear-gradient(to top, rgba(0,0,0,0.74) 0%, rgba(0,0,0,0.40) 46%, rgba(0,0,0,0) 100%)',
    pointerEvents: 'none',
  };
  const videoEyebrowStyle: React.CSSProperties = {
    ...eyebrowStyle, color: 'rgba(255,255,255,0.80)',
  };
  const videoCaptionTitleStyle: React.CSSProperties = {
    ...captionTitleStyle, color: '#ffffff', textShadow: '0 1px 3px rgba(0,0,0,0.45)',
  };

  if (!item) {
    return <div style={{ ...colStyle, alignItems: 'center', justifyContent: 'center', color: '#666' }}>No media available</div>;
  }

  const caption = captionFromItem(item);
  const eyebrow = categoryFromItem(item);
  const showCaption = !props.hideCaption && !!(eyebrow || caption);

  // A full-bleed stage renders video edge-to-edge: no inset, objectFit:cover, and
  // because the title can't sit below it without reintroducing a band, it overlays
  // the bottom on a gradient scrim. An inset stage doesn't take that branch — its
  // video is framed exactly like a still or a document (padded, contained,
  // rounded, title in the caption block underneath), so one stage never presents
  // one media type differently from the rest.
  if (mediaType === 'video' && props.fullBleed) {
    return (
      <div style={{ position: 'relative', width: '100%', height: '100%', backgroundColor, overflow: 'hidden' }}>
        <video
          key={item.id}
          ref={videoRef}
          src={item.url}
          autoPlay
          playsInline
          preload="auto"
          loop={mode === 'browse' || props.videoLoop === true}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', userSelect: 'none' }}
        />
        {showCaption && (
          <div style={videoScrimStyle}>
            {eyebrow && <div style={videoEyebrowStyle}>{eyebrow}</div>}
            {caption && <div style={videoCaptionTitleStyle}>{caption}</div>}
          </div>
        )}
      </div>
    );
  }

  // Attract auto-scrolls the document to the end (then advances); browse lets the
  // visitor scroll it. scrollSpeed 0 in browse disables auto-scroll.
  const docSpeed = props.documentScrollSpeed && props.documentScrollSpeed > 0 ? props.documentScrollSpeed : 40;

  const mediaArea =
    mediaType === 'video' ? (
      // Fills the padded frame rather than sitting at its intrinsic size, so a
      // 1080p clip doesn't shrink into the middle of a 4K panel; 'contain' keeps
      // the whole frame visible, like the reader shows a whole page.
      <video
        key={item.id}
        ref={videoRef}
        src={item.url}
        autoPlay
        playsInline
        preload="auto"
        loop={mode === 'browse' || props.videoLoop === true}
        style={{ ...mediaStyle, width: '100%', height: '100%', objectFit: 'contain' }}
      />
    ) : mediaType === 'pdf' || mediaType === 'tiff' ? (
      <ScrollableDocument
        key={item.id}
        url={item.url}
        kind={mediaType}
        backgroundColor={props.documentBackgroundColor || '#fff'}
        mode={mode}
        scrollSpeed={mode === 'attract' ? docSpeed : 0}
        onComplete={props.onComplete}
        showRail={false}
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
    );

  return (
    <div style={colStyle}>
      <div style={mediaAreaStyle}>{mediaArea}</div>
      {showCaption && (
        <div style={captionWrapStyle}>
          {eyebrow && <div style={eyebrowStyle}>{eyebrow}</div>}
          {caption && <div style={captionTitleStyle}>{caption}</div>}
        </div>
      )}
    </div>
  );
}
