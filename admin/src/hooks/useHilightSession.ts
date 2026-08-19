import { useCallback, useEffect, useRef, useState } from 'react';
import { startHilightSession, endHilightSession, HilightBusyError } from '../lib/hilightApi';
import { decodeFrameHeader, FRAME_HEADER_BYTES, FrameType } from '../lib/hilightProtocol';
import type { FrameHeader } from '../lib/hilightProtocol';
import type { HilightHolder, HilightMode } from '../lib/types';

/**
 * Drives one HiLight session: acquires the lock over REST, opens the relay
 * socket, renders frames to a canvas, and ships input back.
 *
 * PERFORMANCE RULE, non-negotiable: frames and counters live in refs. Only the
 * 1 Hz stats tick and genuine state transitions enter React state. A setState
 * per frame would re-render the tree 15 times a second and stutter the video.
 */

export type SessionPhase = 'idle' | 'requesting' | 'connecting' | 'live' | 'ended' | 'error';

export interface SessionInfo {
  mode: HilightMode;
  screenIndex: number;
  width: number;
  height: number;
  url?: string;
  title?: string;
}

export interface SessionStats {
  fps: number;
  kbps: number;
  frames: number;
  dropped: number;
  /** 0 = full quality; the relay steps this up under backpressure. */
  throttleLevel: number;
}

export interface RemoteFile {
  name: string;
  size: number;
  modified: string;
}

export interface DownloadState {
  name: string;
  received: number;
  total: number;
  chunks: number;
}

export interface HilightSessionApi {
  phase: SessionPhase;
  error: string | null;
  endReason: string | null;
  busyHolder: HilightHolder | null;
  info: SessionInfo | null;
  stats: SessionStats;
  clipboardText: string | null;
  files: RemoteFile[] | null;
  /** The folder on the device those files live in, as the agent reports it. */
  filesRoot: string | null;
  download: DownloadState | null;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  /** Source frame geometry, for mapping pointer coordinates. */
  sourceSize: React.RefObject<{ width: number; height: number }>;
  connect: (opts?: { mode?: HilightMode; screenIndex?: number }) => Promise<void>;
  disconnect: () => Promise<void>;
  sendInput: (payload: Record<string, unknown>) => void;
  setScreen: (screenIndex: number) => void;
  setMode: (mode: HilightMode) => void;
  setQuality: (patch: { fps?: number; quality?: number; maxWidth?: number }) => void;
  requestKeyframe: () => void;
  pushClipboard: (text: string) => void;
  pullClipboard: () => void;
  listFiles: () => void;
  fetchFile: (name: string) => void;
  deleteFile: (name: string) => void;
}

const EMPTY_STATS: SessionStats = { fps: 0, kbps: 0, frames: 0, dropped: 0, throttleLevel: 0 };

export function useHilightSession(deviceId: string): HilightSessionApi {
  const [phase, setPhase] = useState<SessionPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [endReason, setEndReason] = useState<string | null>(null);
  const [busyHolder, setBusyHolder] = useState<HilightHolder | null>(null);
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const [stats, setStats] = useState<SessionStats>(EMPTY_STATS);
  const [clipboardText, setClipboardText] = useState<string | null>(null);
  const [files, setFiles] = useState<RemoteFile[] | null>(null);
  const [filesRoot, setFilesRoot] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadState | null>(null);

  // An in-flight download. Chunks arrive as binary frames interleaved with
  // video, so the assembly buffer lives in a ref alongside the frame path.
  const incomingRef = useRef<{ name: string; total: number; parts: ArrayBuffer[] } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceSize = useRef({ width: 0, height: 0 });

  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const statsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const closingRef = useRef(false);

  // Single-slot frame buffer: newest wins. The client twin of the server's
  // drop-don't-queue policy — a frame we haven't drawn yet is already stale.
  const pendingRef = useRef<{ buf: ArrayBuffer; header: FrameHeader } | null>(null);
  const decodingRef = useRef(false);
  // Whether a picture has arrived on this session. A ref, not state: this must
  // cost nothing on the per-frame path.
  const sawFrameRef = useRef(false);

  const counters = useRef({ frames: 0, bytes: 0, dropped: 0, throttleLevel: 0, lastTick: Date.now() });

  // --- Rendering ---

  const drawNext = useCallback(() => {
    if (decodingRef.current) return; // the in-flight draw will pick up the newest
    const next = pendingRef.current;
    if (!next) return;
    pendingRef.current = null;
    decodingRef.current = true;

    const jpeg = next.buf.slice(FRAME_HEADER_BYTES);
    const blob = new Blob([jpeg], { type: 'image/jpeg' });

    createImageBitmap(blob)
      .then((bmp) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          bmp.close();
          return;
        }
        if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          ctxRef.current = null;
        }
        if (!ctxRef.current) {
          ctxRef.current = canvas.getContext('2d', {
            alpha: false,
            // Lets the browser skip a compositor round-trip; visibly smoother.
            desynchronized: true,
          });
        }
        // Fractions are scale-invariant, so sizing the canvas to the received
        // JPEG (rather than the kiosk's native resolution) costs nothing in
        // accuracy and saves upscaling a 1600px image onto a 4K canvas.
        sourceSize.current = { width: bmp.width, height: bmp.height };
        ctxRef.current?.drawImage(bmp, 0, 0);
        // Without this, every frame leaks a GPU-backed bitmap.
        bmp.close();
      })
      .catch(() => {
        /* a corrupt frame is not worth surfacing — the next one will be fine */
      })
      .finally(() => {
        decodingRef.current = false;
        if (pendingRef.current) drawNext();
      });
  }, []);

  // --- Socket plumbing ---

  const send = useCallback((message: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(message));
  }, []);

  const teardown = useCallback(() => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    if (statsTimerRef.current) {
      clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
    pendingRef.current = null;
    sessionIdRef.current = null;
  }, []);

  const handleJson = useCallback((raw: string) => {
    let msg: { type?: string; payload?: Record<string, unknown> };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    switch (msg.type) {
      case 'hilight:attached':
        setPhase('connecting');
        break;

      case 'hilight:ready': {
        const p = msg.payload || {};
        setInfo({
          mode: (p.mode as HilightMode) || 'cdp',
          screenIndex: (p.screenIndex as number) ?? 0,
          width: (p.width as number) ?? 0,
          height: (p.height as number) ?? 0,
          url: p.url as string | undefined,
          title: p.title as string | undefined,
        });
        setPhase('live');
        setError(null);
        break;
      }

      case 'hilight:error': {
        const message = (msg.payload?.message as string) || 'The device reported an error';
        const recoverable = msg.payload?.recoverable !== false;
        setError(message);
        if (!recoverable) setPhase('error');
        break;
      }

      case 'hilight:ended':
        setEndReason((msg.payload?.reason as string) || 'ended');
        setPhase('ended');
        break;

      case 'hilight:throttled':
        counters.current.throttleLevel = (msg.payload?.level as number) ?? 0;
        break;

      case 'hilight:mode-changed':
        setInfo((prev) => (prev ? { ...prev, mode: msg.payload?.mode as HilightMode } : prev));
        break;

      case 'hilight:screen-changed':
        setInfo((prev) =>
          prev ? { ...prev, screenIndex: (msg.payload?.screenIndex as number) ?? 0 } : prev
        );
        break;

      case 'hilight:clipboard':
        setClipboardText((msg.payload?.text as string) ?? '');
        break;

      case 'hilight:files':
        setFiles(((msg.payload?.files as RemoteFile[]) ?? []).slice(0, 500));
        setFilesRoot((msg.payload?.root as string) || null);
        break;

      case 'hilight:file-begin': {
        const p = msg.payload || {};
        incomingRef.current = {
          name: (p.name as string) || 'download',
          total: (p.size as number) || 0,
          parts: [],
        };
        setDownload({
          name: (p.name as string) || 'download',
          received: 0,
          total: (p.size as number) || 0,
          chunks: (p.chunks as number) || 0,
        });
        break;
      }

      case 'hilight:file-end': {
        const pending = incomingRef.current;
        incomingRef.current = null;
        setDownload(null);
        if (!pending) break;
        // Hand it to the browser as a download and let the user choose where
        // it lands. Nothing is written anywhere until they say so.
        const blob = new Blob(pending.parts, { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = pending.name;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        // Revoked on the next tick: revoking synchronously can beat the click.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        break;
      }

      case 'hilight:file-received':
        setFiles(null); // the follow-up hilight:files repopulates it
        break;

      default:
        break;
    }
  }, []);

  const connect = useCallback(
    async (opts: { mode?: HilightMode; screenIndex?: number } = {}) => {
      if (phase === 'requesting' || phase === 'connecting' || phase === 'live') return;

      closingRef.current = false;
      setError(null);
      setEndReason(null);
      setBusyHolder(null);
      setPhase('requesting');
      counters.current = { frames: 0, bytes: 0, dropped: 0, throttleLevel: 0, lastTick: Date.now() };
      sawFrameRef.current = false;
      setStats(EMPTY_STATS);

      let grant;
      try {
        grant = await startHilightSession(deviceId, opts);
      } catch (err) {
        if (err instanceof HilightBusyError) {
          setBusyHolder(err.holder);
          setError(err.message);
        } else {
          setError(err instanceof Error ? err.message : 'Could not start the session');
        }
        setPhase('error');
        return;
      }

      sessionIdRef.current = grant.session_id;
      setPhase('connecting');

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url =
        `${protocol}//${window.location.host}${grant.relay_path}` +
        `?session=${encodeURIComponent(grant.session_id)}` +
        `&token=${encodeURIComponent(grant.relay_token)}`;

      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          handleJson(event.data);
          return;
        }
        const buf = event.data as ArrayBuffer;
        const header = decodeFrameHeader(buf);
        if (!header) return;

        counters.current.bytes += buf.byteLength;

        if (header.type === FrameType.FILE_CHUNK) {
          const pending = incomingRef.current;
          if (!pending) return;
          const chunk = buf.slice(FRAME_HEADER_BYTES);
          pending.parts.push(chunk);
          const received = pending.parts.reduce((sum, part) => sum + part.byteLength, 0);
          setDownload((prev) => (prev ? { ...prev, received } : prev));
          return;
        }

        // Only picture frames count towards fps; a transfer would otherwise
        // read as a frame-rate spike in the toolbar.
        counters.current.frames += 1;

        // A picture is proof the session is streaming, whatever happened to
        // the agent's `hilight:ready`. Without this, a lost announcement means
        // an overlay that never lifts while frames pile up on the canvas
        // behind it. Fires once per session, so the frame path stays free of
        // setState.
        if (!sawFrameRef.current) {
          sawFrameRef.current = true;
          setPhase((prev) => (prev === 'requesting' || prev === 'connecting' ? 'live' : prev));
        }

        pendingRef.current = { buf, header };
        drawNext();
      };

      ws.onclose = () => {
        if (closingRef.current) return;
        setPhase((prev) => (prev === 'ended' || prev === 'error' ? prev : 'ended'));
      };

      ws.onerror = () => {
        setError('Lost the connection to the device');
      };

      // Bumps the server's idle clock — but only while this tab is actually
      // visible, so a forgotten background tab still times out at 15 minutes.
      heartbeatRef.current = setInterval(() => {
        if (document.visibilityState !== 'visible') return;
        send({ type: 'hilight:heartbeat' });
      }, grant.heartbeat_ms || 15_000);

      statsTimerRef.current = setInterval(() => {
        const c = counters.current;
        const now = Date.now();
        const elapsed = Math.max(1, now - c.lastTick) / 1000;
        setStats({
          fps: Math.round(c.frames / elapsed),
          kbps: Math.round(c.bytes / elapsed / 128), // bytes/s → kbit/s
          frames: c.frames,
          dropped: c.dropped,
          throttleLevel: c.throttleLevel,
        });
        c.frames = 0;
        c.bytes = 0;
        c.lastTick = now;
      }, 1000);
    },
    [deviceId, phase, drawNext, handleJson, send]
  );

  const disconnect = useCallback(async () => {
    closingRef.current = true;
    send({ type: 'hilight:end' });
    teardown();
    setPhase('ended');
    try {
      await endHilightSession(deviceId);
    } catch {
      // The socket close already released it server-side; nothing to do.
    }
  }, [deviceId, send, teardown]);

  // Tear the session down when the page unmounts or the tab goes away, rather
  // than leaving the fleet-wide lock held until the reaper notices.
  useEffect(() => {
    const onUnload = () => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'hilight:end' }));
        ws.close();
      }
    };
    window.addEventListener('pagehide', onUnload);
    return () => {
      window.removeEventListener('pagehide', onUnload);
      closingRef.current = true;
      teardown();
    };
  }, [teardown]);

  // Nobody is looking — give the lock back at once.
  //
  // There is one session for the whole fleet, so an operator who switched to
  // another tab and forgot is blocking every other administrator for up to the
  // full 15-minute idle timeout. `hidden` means the tab was switched away or
  // the window minimised; alt-tabbing to another application does not fire it,
  // so this does not interrupt someone who is still working.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') return;
      if (!wsRef.current) return;
      setEndReason('hidden');
      void disconnect();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [disconnect]);

  const sendInput = useCallback(
    (payload: Record<string, unknown>) => send({ type: 'hilight:input', payload }),
    [send]
  );

  return {
    phase,
    error,
    endReason,
    busyHolder,
    info,
    stats,
    clipboardText,
    files,
    filesRoot,
    download,
    canvasRef,
    sourceSize,
    connect,
    disconnect,
    sendInput,
    setScreen: useCallback(
      (screenIndex: number) => send({ type: 'hilight:set-screen', payload: { screenIndex } }),
      [send]
    ),
    setMode: useCallback(
      (mode: HilightMode) => send({ type: 'hilight:set-mode', payload: { mode } }),
      [send]
    ),
    setQuality: useCallback(
      (patch: { fps?: number; quality?: number; maxWidth?: number }) =>
        send({ type: 'hilight:set-quality', payload: patch }),
      [send]
    ),
    requestKeyframe: useCallback(() => send({ type: 'hilight:request-keyframe' }), [send]),
    pushClipboard: useCallback(
      (text: string) => send({ type: 'hilight:clipboard-push', payload: { text } }),
      [send]
    ),
    pullClipboard: useCallback(() => send({ type: 'hilight:clipboard-pull' }), [send]),
    listFiles: useCallback(() => send({ type: 'hilight:file-list' }), [send]),
    fetchFile: useCallback(
      (name: string) => send({ type: 'hilight:file-fetch', payload: { path: name } }),
      [send]
    ),
    deleteFile: useCallback(
      (name: string) => send({ type: 'hilight:file-delete', payload: { path: name } }),
      [send]
    ),
  };
}
