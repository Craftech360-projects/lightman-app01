import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import { URL } from 'url';
import { env } from '../lib/env.js';
import {
  decodeFrameHeader,
  FrameType,
  adminMessageSchema,
  AGENT_MESSAGE_TYPES,
  FRAME_HEADER_BYTES,
} from '../lib/hilightProtocol.js';
import {
  getActiveSession,
  verifyRelayToken,
  markAdminAttached,
  markAdminDetached,
  markAgentAttached,
  markAgentDetached,
  noteActivity,
  noteAgentAlive,
  noteFirstFrame,
  bumpCounters,
  setSessionMode,
  setSessionScreen,
  endSession,
  setHilightTransport,
  HEARTBEAT_MS,
} from './hilightSession.js';

/**
 * The HiLight media relay.
 *
 * A dedicated socket pair because neither existing WebSocket can carry this:
 * the agent's control socket is JSON-text behind a lossy 100-message queue, and
 * the admin socket JSON.parses every message unconditionally.
 *
 * The server is a dumb pipe with one opinion — backpressure. It reads the
 * 16-byte header to classify a frame, then forwards the same Buffer.
 */

// 4 MiB fits a 4K JPEG and a 1 MiB file chunk, while denying a buggy agent a
// 100 MiB allocation.
const MAX_PAYLOAD = 4 * 1024 * 1024;

/** Above this the admin's socket is falling behind — start dropping frames. */
const HIGH_WATER = 2 * 1024 * 1024;
/** Above this it is hopeless; end the session rather than buffer to an OOM. */
const KILL_WATER = 12 * 1024 * 1024;
/** Sustained time below HIGH_WATER/4 before stepping quality back up. */
const RECOVER_AFTER_MS = 5_000;
/** At most one throttle instruction per second, however bad it gets. */
const THROTTLE_COOLDOWN_MS = 1_000;

/** Quality ladder. Index 0 is the default; the relay walks down under load. */
const QUALITY_LADDER = [
  { fps: 15, quality: 60 },
  { fps: 10, quality: 45 },
  { fps: 6, quality: 35 },
  { fps: 3, quality: 35 },
];

/** Input is cheap to send and expensive to replay — cap it. */
const INPUT_BUCKET_CAPACITY = 200;
const INPUT_BUCKET_REFILL_PER_SEC = 200;

interface Relay {
  sessionId: string;
  admin: WebSocket | null;
  agent: WebSocket | null;
  level: number;
  lastThrottleAt: number;
  goodSince: number | null;
  inputTokens: number;
  lastRefillAt: number;
  /**
   * The agent's session-establishing messages, kept verbatim so an admin that
   * attaches *after* them can still be brought up to date.
   *
   * The agent is told to start the moment the lock is taken, so it routinely
   * wins the race to the relay: it opens its socket, opens its capture source
   * and announces `hilight:ready` before the browser has finished its own
   * upgrade. Forwarding to a null admin used to drop that announcement on the
   * floor, and since the client only leaves its overlay on `ready`, the
   * operator sat behind "Connecting to …" forever while frames were being
   * painted onto the canvas underneath. Nothing timed it out either: frames
   * were arriving, so the no-frames reaper was satisfied.
   */
  ready: Buffer | null;
  screens: Buffer | null;
  /** A recoverable notice from before `ready` — e.g. "desktop helper is down,
   *  showing the Chrome view". Lost in exactly the same window. */
  earlyError: Buffer | null;
}

// --- State ---

let wss: WebSocketServer | null = null;
let relay: Relay | null = null;
let keepAlive: NodeJS.Timeout | null = null;

// --- Public API ---

export function initHilightWs(server: Server): void {
  wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD,
    // JPEG is already compressed; deflate would burn CPU per frame for nothing.
    perMessageDeflate: false,
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '', `http://${request.headers.host}`).pathname;

    if (pathname === '/ws/hilight' || pathname === '/ws/hilight/agent') {
      // WS upgrades bypass the cors middleware entirely. Advisory only while
      // CORS_ORIGIN is '*' (which it is in the documented docker run).
      checkOrigin(request.headers.origin, pathname);

      wss!.handleUpgrade(request, socket, head, (ws) => {
        wss!.emit('connection', ws, request);
      });
    }
    // Other paths belong to display/admin/agent WS — leave them alone.
  });

  wss.on('connection', (ws, request) => {
    handleConnection(ws, request);
  });

  keepAlive = setInterval(() => {
    if (!relay) return;
    if (relay.admin?.readyState === WebSocket.OPEN) relay.admin.ping();
    if (relay.agent?.readyState === WebSocket.OPEN) relay.agent.ping();
    considerRecovery();
  }, HEARTBEAT_MS);

  setHilightTransport({
    closeAdmin(sessionId, code, reason) {
      if (relay?.sessionId !== sessionId) return;
      closeSide(relay, 'admin', code, reason);
    },
    closeAgent(sessionId, code, reason) {
      if (relay?.sessionId !== sessionId) return;
      closeSide(relay, 'agent', code, reason);
      relay = null;
    },
    notifyAdmin(sessionId, message) {
      if (relay?.sessionId !== sessionId) return;
      sendJson(relay.admin, message);
    },
    notifyAgent(sessionId, message) {
      if (relay?.sessionId !== sessionId) return false;
      if (!relay.agent || relay.agent.readyState !== WebSocket.OPEN) return false;
      sendJson(relay.agent, message);
      return true;
    },
  });

  console.log('  HiLight WS:  ws://localhost:PORT/ws/hilight');
}

export function closeHilightWs(): void {
  if (keepAlive) {
    clearInterval(keepAlive);
    keepAlive = null;
  }
  setHilightTransport(null);
  if (relay) {
    closeSide(relay, 'admin', 1001, 'Server shutting down');
    closeSide(relay, 'agent', 1001, 'Server shutting down');
    relay = null;
  }
  if (wss) {
    wss.close();
    wss = null;
  }
}

// --- Connection handling ---

function handleConnection(
  ws: WebSocket,
  request: { url?: string; headers: { host?: string } }
): void {
  const url = new URL(request.url || '', `http://${request.headers.host}`);
  const side: 'admin' | 'agent' = url.pathname === '/ws/hilight/agent' ? 'agent' : 'admin';
  const sessionId = url.searchParams.get('session') || '';
  const token = url.searchParams.get('token') || '';

  const session = getActiveSession();
  if (!session || session.id !== sessionId) {
    ws.close(4004, 'No such session');
    return;
  }

  // A single-purpose relay credential, compared in constant time. Deliberately
  // not the admin JWT: that would put a 24h all-sites token in access logs.
  if (!verifyRelayToken(sessionId, token, side)) {
    console.warn(`[HiLightWS] Rejected ${side} socket with a bad token for ${sessionId.slice(0, 8)}`);
    ws.close(4003, 'Invalid relay token');
    return;
  }

  ws.binaryType = 'nodebuffer';

  if (!relay || relay.sessionId !== sessionId) {
    relay = {
      sessionId,
      admin: null,
      agent: null,
      level: 0,
      lastThrottleAt: 0,
      goodSince: null,
      inputTokens: INPUT_BUCKET_CAPACITY,
      lastRefillAt: Date.now(),
      ready: null,
      screens: null,
      earlyError: null,
    };
  }

  const previous = relay[side];
  relay[side] = ws;
  if (previous && previous !== ws) {
    // Same identity-guard problem as agentWs: install the new socket first so
    // the old one's close handler can tell it is stale.
    previous.close(4009, 'Replaced by a newer connection');
  }

  console.log(`[HiLightWS] ${side} attached to session ${sessionId.slice(0, 8)}`);

  ws.on('pong', () => {
    if (side === 'agent') noteAgentAlive(sessionId);
  });

  ws.on('message', (data, isBinary) => {
    if (side === 'agent') {
      handleAgentData(sessionId, data as Buffer, isBinary);
    } else {
      handleAdminData(sessionId, data as Buffer, isBinary);
    }
  });

  ws.on('close', () => {
    if (relay?.[side] !== ws) return; // stale socket, superseded
    relay[side] = null;
    console.log(`[HiLightWS] ${side} detached from session ${sessionId.slice(0, 8)}`);
    if (side === 'admin') {
      markAdminDetached(sessionId);
    } else {
      markAgentDetached(sessionId);
    }
  });

  ws.on('error', (err) => {
    console.error(`[HiLightWS] ${side} socket error:`, err);
  });

  if (side === 'admin') {
    markAdminAttached(sessionId);
    sendJson(ws, {
      type: 'hilight:attached',
      payload: { sessionId, mode: session.mode, screenIndex: session.screenIndex },
    });
    // Replay whatever the agent already said. On a first connect this closes
    // the start-up race; on a reattach inside the grace window it repaints the
    // toolbar without waiting for the agent's resume.
    if (relay.earlyError) forwardRaw(ws, relay.earlyError, false);
    if (relay.ready) forwardRaw(ws, relay.ready, false);
    if (relay.screens) forwardRaw(ws, relay.screens, false);
  } else {
    markAgentAttached(sessionId);
  }
}

// --- Agent → admin ---

function handleAgentData(sessionId: string, data: Buffer, isBinary: boolean): void {
  if (!relay || relay.sessionId !== sessionId) return;
  noteAgentAlive(sessionId);

  if (!isBinary) {
    let msg: { type?: string };
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!msg.type || !AGENT_MESSAGE_TYPES.has(msg.type)) return;

    if (msg.type === 'hilight:mode-changed') {
      const mode = (msg as { payload?: { mode?: string } }).payload?.mode;
      if (mode === 'cdp' || mode === 'desktop') setSessionMode(sessionId, mode);
    }
    if (msg.type === 'hilight:screen-changed') {
      const idx = (msg as { payload?: { screenIndex?: number } }).payload?.screenIndex;
      if (typeof idx === 'number') setSessionScreen(sessionId, idx);
    }
    if (msg.type === 'hilight:clipboard') {
      bumpCounters(sessionId, { clipboard_sync_count: 1 });
    }

    // Copy before keeping: ws hands us a Buffer it is free to reuse.
    if (msg.type === 'hilight:ready') {
      relay.ready = Buffer.from(data);
      relay.screens = null;
    } else if (msg.type === 'hilight:screens') {
      relay.screens = Buffer.from(data);
    } else if (msg.type === 'hilight:error' && !relay.ready) {
      relay.earlyError = Buffer.from(data);
    }

    forwardRaw(relay.admin, data, false);
    return;
  }

  const header = decodeFrameHeader(data);
  if (!header) return; // malformed — drop, never relay
  if (data.length <= FRAME_HEADER_BYTES) return;

  const admin = relay.admin;
  if (!admin || admin.readyState !== WebSocket.OPEN) {
    bumpCounters(sessionId, { dropped_frame_count: 1 });
    return;
  }

  const buffered = admin.bufferedAmount;

  if (buffered > KILL_WATER) {
    console.warn(
      `[HiLightWS] Admin socket ${Math.round(buffered / 1024)}KB behind — ending session`
    );
    void endSession('slow_admin', { sessionId });
    return;
  }

  // Drop, never queue. A late frame is worthless, and queueing frames
  // server-side is exactly how a 100 MiB socket buffer and an OOM happen.
  // Keyframes and file chunks are exempt: dropping a keyframe leaves the canvas
  // permanently stale, and dropping a file chunk corrupts the transfer.
  if (buffered > HIGH_WATER && header.type === FrameType.FRAME) {
    bumpCounters(sessionId, { dropped_frame_count: 1 });
    relay.goodSince = null;
    requestThrottle(relay, 'down');
    return;
  }

  if (buffered < HIGH_WATER / 4) {
    if (relay.goodSince === null) relay.goodSince = Date.now();
  } else {
    relay.goodSince = null;
  }

  admin.send(data, { binary: true });

  if (header.type === FrameType.FILE_CHUNK) {
    bumpCounters(sessionId, { bytes_sent: data.length });
  } else {
    bumpCounters(sessionId, { frame_count: 1, bytes_sent: data.length });
    noteFirstFrame(sessionId);
  }
}

// --- Admin → agent ---

function handleAdminData(sessionId: string, data: Buffer, isBinary: boolean): void {
  if (!relay || relay.sessionId !== sessionId) return;

  // The admin sends control and input only. Binary from this side would be a
  // file upload, which Phase 4 routes through HTTP, not here.
  if (isBinary) return;

  let raw: unknown;
  try {
    raw = JSON.parse(data.toString());
  } catch {
    return;
  }

  const parsed = adminMessageSchema.safeParse(raw);
  if (!parsed.success) {
    console.warn('[HiLightWS] Rejected malformed admin message:', parsed.error.issues[0]?.message);
    return;
  }
  const msg = parsed.data;

  switch (msg.type) {
    case 'hilight:heartbeat':
      // Bumps the idle clock. The client sends this only while its tab is
      // visible, so a backgrounded tab still times out.
      noteActivity(sessionId);
      return;

    case 'hilight:end':
      void endSession('user_ended', { sessionId });
      return;

    case 'hilight:input': {
      if (!takeInputToken(relay)) return;
      noteActivity(sessionId);
      bumpCounters(sessionId, { input_event_count: 1 });
      break;
    }

    case 'hilight:set-mode':
      setSessionMode(sessionId, msg.payload.mode);
      noteActivity(sessionId);
      // A new capture source is starting, so the cached announcement is about
      // to be superseded — never replay the old one over the new mode.
      invalidateCachedState(relay);
      break;

    case 'hilight:set-screen':
      setSessionScreen(sessionId, msg.payload.screenIndex);
      noteActivity(sessionId);
      invalidateCachedState(relay);
      break;

    case 'hilight:clipboard-push':
      bumpCounters(sessionId, { clipboard_sync_count: 1 });
      noteActivity(sessionId);
      break;

    default:
      noteActivity(sessionId);
      break;
  }

  sendJson(relay.agent, msg as unknown as Record<string, unknown>);
}

function invalidateCachedState(r: Relay): void {
  r.ready = null;
  r.screens = null;
  r.earlyError = null;
}

// --- Backpressure control ---

function requestThrottle(r: Relay, direction: 'down' | 'up'): void {
  const now = Date.now();
  if (now - r.lastThrottleAt < THROTTLE_COOLDOWN_MS) return;

  const next =
    direction === 'down'
      ? Math.min(r.level + 1, QUALITY_LADDER.length - 1)
      : Math.max(r.level - 1, 0);
  if (next === r.level) return;

  r.level = next;
  r.lastThrottleAt = now;
  r.goodSince = null;

  const step = QUALITY_LADDER[next];
  sendJson(r.agent, { type: 'hilight:throttle', payload: { ...step, level: next } });
  sendJson(r.admin, { type: 'hilight:throttled', payload: { ...step, level: next } });
  console.log(`[HiLightWS] Throttle ${direction} → ${step.fps}fps q${step.quality}`);
}

function considerRecovery(): void {
  if (!relay || relay.level === 0 || relay.goodSince === null) return;
  if (Date.now() - relay.goodSince < RECOVER_AFTER_MS) return;
  requestThrottle(relay, 'up');
}

function takeInputToken(r: Relay): boolean {
  const now = Date.now();
  const elapsed = (now - r.lastRefillAt) / 1000;
  if (elapsed > 0) {
    r.inputTokens = Math.min(
      INPUT_BUCKET_CAPACITY,
      r.inputTokens + elapsed * INPUT_BUCKET_REFILL_PER_SEC
    );
    r.lastRefillAt = now;
  }
  if (r.inputTokens < 1) return false;
  r.inputTokens -= 1;
  return true;
}

// --- Small utilities ---

function sendJson(ws: WebSocket | null, message: Record<string, unknown>): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(message));
}

function forwardRaw(ws: WebSocket | null, data: Buffer, binary: boolean): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(data, { binary });
}

function closeSide(r: Relay, side: 'admin' | 'agent', code: number, reason: string): void {
  const ws = r[side];
  r[side] = null;
  if (!ws) return;
  if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
    ws.close(code, reason.slice(0, 120));
  }
}

function checkOrigin(origin: string | undefined, pathname: string): void {
  if (!origin) return; // the agent sends none — normal for a non-browser client
  if (env.CORS_ORIGIN === '*') return;
  const allowed = env.CORS_ORIGIN.split(',').map((o) => o.trim());
  if (!allowed.includes(origin)) {
    console.warn(`[HiLightWS] Upgrade to ${pathname} from unexpected origin: ${origin}`);
  }
}
