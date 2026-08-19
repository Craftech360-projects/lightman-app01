import crypto from 'crypto';
import { getDb } from '../lib/db.js';
import { createAuditLog } from '../services/auditLog.js';
import { sendCommandToAgent, onAgentDisconnected, getAgentClient } from './agentWs.js';

/**
 * HiLight session lock — exactly one remote-control session server-wide.
 *
 * The in-memory singleton IS the lock; the DB row is only the record. That
 * split is deliberate: the thing being guarded is a pair of live sockets that
 * exist only in this process, so a DB-primary lock would survive a container
 * restart and deadlock the entire fleet on a session whose sockets are long
 * gone — precisely the failure this feature exists to avoid. The table's
 * partial unique index on is_active_lock is a bug-catcher, not the lock: a
 * 23505 from it means the in-memory lock has a hole.
 */

// --- Tunables ---

/** Window for both sockets to attach after acquire. Deliberately below the 30s
 *  Express timeout so the reaper, not Express, resolves a wedged agent. */
export const CONNECT_TIMEOUT_MS = 20_000;
/** No input for this long ends the session. Bumped by input and heartbeat only —
 *  never by frames, or a passive viewer would hold the lock forever. */
export const IDLE_TIMEOUT_MS = 900_000; // 15 minutes
/** Admin heartbeat cadence; the client sends this only while the tab is visible. */
export const HEARTBEAT_MS = 15_000;
/** A Wi-Fi blip shouldn't cost a re-acquire. */
export const DISCONNECT_GRACE_MS = 5_000;
/** No frame and no pong from the agent for this long ends the session. */
export const AGENT_STALE_MS = 30_000;

/**
 * How long a fully-attached session may go without ever producing a picture.
 *
 * Attached is not the same as streaming: both sockets can connect while the
 * agent has no capture source at all (no Chrome on 9222 and no desktop helper,
 * i.e. `modes: []`). Such a session used to live forever — CONNECT_TIMEOUT_MS is
 * gated on `pending`, and the idle clock is bumped by the admin's own 15s
 * heartbeat, so it never went stale. The admin just watched a spinner.
 * Deliberately above CONNECT_TIMEOUT_MS: the agent may legitimately spend a few
 * seconds starting the helper or attaching to CDP before the first frame.
 */
export const READY_TIMEOUT_MS = 25_000;
/** Lateness here costs a fleet-wide deadlock, so this runs far tighter than agentWs' 30s. */
export const REAPER_INTERVAL_MS = 5_000;
/** Below super_admin, force-release requires the holder to be idle at least this long. */
export const FORCE_RELEASE_MIN_IDLE_S = 60;
/** Session history retention. */
const RETENTION_DAYS = 90;
const RETENTION_SWEEP_MS = 6 * 60 * 60 * 1000;

// --- Types ---

export type HilightMode = 'cdp' | 'desktop';
export type SessionPhase = 'pending' | 'active' | 'ending';

export type EndReason =
  | 'user_ended'
  | 'idle_timeout'
  | 'connect_timeout'
  /** Both sockets attached but the agent never produced a picture. */
  | 'no_frames'
  | 'admin_disconnect'
  | 'agent_disconnect'
  | 'agent_error'
  | 'slow_admin'
  | 'force_released'
  | 'server_restart';

export interface SessionCounters {
  frame_count: number;
  dropped_frame_count: number;
  bytes_sent: number;
  input_event_count: number;
  clipboard_sync_count: number;
  file_transfer_count: number;
  file_transfer_bytes: number;
  screen_switch_count: number;
  mode_switch_count: number;
}

export interface ActiveSession {
  id: string;
  deviceId: string;
  deviceName: string;
  deviceSlug: string;
  siteId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  mode: HilightMode;
  screenIndex: number;
  phase: SessionPhase;
  /** Relay tokens — single-purpose, short-lived, never the admin JWT. */
  adminToken: string;
  agentToken: string;
  startedAt: number;
  connectedAt: number | null;
  /** Idle clock. Bumped by input + heartbeat only. */
  lastActivityAt: number;
  /** Last frame or pong from the agent. */
  lastAgentAt: number;
  /** When the first picture frame arrived. Null means it never streamed. */
  firstFrameAt: number | null;
  adminAttached: boolean;
  agentAttached: boolean;
  /** When the admin socket dropped; cleared if it reattaches within the grace window. */
  adminDroppedAt: number | null;
  agentVersion: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  counters: SessionCounters;
}

/** Snapshot handed to a caller who was refused the lock (or who is polling). */
export interface HolderInfo {
  session_id: string;
  device_id: string;
  device_name: string;
  device_slug: string;
  site_id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  mode: HilightMode;
  screen_index: number;
  status: SessionPhase;
  started_at: string;
  seconds_idle: number;
  seconds_elapsed: number;
  is_self: boolean;
  can_force_release: boolean;
  stale_after_seconds: number;
}

export interface AcquireInput {
  deviceId: string;
  siteId: string;
  deviceName: string;
  deviceSlug: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  mode: HilightMode;
  screenIndex: number;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export type AcquireResult =
  | { ok: true; session: ActiveSession }
  | { ok: false; reason: 'busy'; holder: HolderInfo }
  | { ok: false; reason: 'lock_conflict' };

/**
 * The relay's hooks into the lock. Registered by hilightWs so this module never
 * imports it back (and so Phase 0 runs standalone, with every call a no-op).
 */
export interface HilightTransport {
  closeAdmin(sessionId: string, code: number, reason: string): void;
  closeAgent(sessionId: string, code: number, reason: string): void;
  notifyAdmin(sessionId: string, message: Record<string, unknown>): void;
  /** Server-originated instruction to the agent — a file push, which starts
   *  from an HTTP upload rather than from anything the admin socket said.
   *  Returns false when the agent isn't attached. */
  notifyAgent(sessionId: string, message: Record<string, unknown>): boolean;
}

// --- State ---

let active: ActiveSession | null = null;
let reaper: NodeJS.Timeout | null = null;
let retentionTimer: NodeJS.Timeout | null = null;
let transport: HilightTransport | null = null;
let unsubscribeAgentDisconnect: (() => void) | null = null;

export function setHilightTransport(t: HilightTransport | null): void {
  transport = t;
}

// --- Lifecycle ---

/**
 * Clear any session row left open by a previous process. Without this a crash
 * or a routine `docker build` redeploy would leave an un-endable row behind.
 */
export async function initHilightSessions(): Promise<void> {
  active = null;

  try {
    const db = getDb();
    const orphaned = await db('hilight_sessions')
      .whereNull('ended_at')
      .update({
        status: 'ended',
        end_reason: 'server_restart',
        ended_at: db.fn.now(),
        is_active_lock: null,
      });
    if (orphaned > 0) {
      console.log(`[HiLight] Cleared ${orphaned} orphaned session(s) from a previous run`);
    }
  } catch (err) {
    console.error('[HiLight] Startup cleanup failed:', err);
  }

  if (!reaper) {
    reaper = setInterval(runReaper, REAPER_INTERVAL_MS);
    reaper.unref?.();
  }
  if (!retentionTimer) {
    retentionTimer = setInterval(() => void pruneOldSessions(), RETENTION_SWEEP_MS);
    retentionTimer.unref?.();
    void pruneOldSessions();
  }
  if (!unsubscribeAgentDisconnect) {
    unsubscribeAgentDisconnect = onAgentDisconnected((deviceId) => {
      if (active && active.deviceId === deviceId) {
        void endSession('agent_disconnect');
      }
    });
  }

  console.log('  HiLight:     session lock armed (1 concurrent session)');
}

export function stopHilightSessions(): void {
  if (reaper) {
    clearInterval(reaper);
    reaper = null;
  }
  if (retentionTimer) {
    clearInterval(retentionTimer);
    retentionTimer = null;
  }
  if (unsubscribeAgentDisconnect) {
    unsubscribeAgentDisconnect();
    unsubscribeAgentDisconnect = null;
  }
  if (active) {
    void endSession('server_restart');
  }
}

// --- Queries ---

export function getActiveSession(): ActiveSession | null {
  return active;
}

export function isDeviceBusy(deviceId: string): boolean {
  return !!active && active.deviceId === deviceId;
}

export function describeHolder(
  requesterId: string | undefined,
  requesterRole: string | undefined
): HolderInfo | null {
  if (!active) return null;

  const now = Date.now();
  const idleMs = now - active.lastActivityAt;
  const secondsIdle = Math.floor(idleMs / 1000);
  const isSelf = !!requesterId && requesterId === active.userId;

  return {
    session_id: active.id,
    device_id: active.deviceId,
    device_name: active.deviceName,
    device_slug: active.deviceSlug,
    site_id: active.siteId,
    user_id: active.userId,
    user_name: active.userName,
    user_email: active.userEmail,
    mode: active.mode,
    screen_index: active.screenIndex,
    status: active.phase,
    started_at: new Date(active.startedAt).toISOString(),
    seconds_idle: secondsIdle,
    seconds_elapsed: Math.floor((now - active.startedAt) / 1000),
    is_self: isSelf,
    can_force_release:
      isSelf ||
      requesterRole === 'super_admin' ||
      secondsIdle >= FORCE_RELEASE_MIN_IDLE_S,
    stale_after_seconds: Math.max(0, Math.ceil((IDLE_TIMEOUT_MS - idleMs) / 1000)),
  };
}

// --- Acquire / release ---

export async function acquireSession(input: AcquireInput): Promise<AcquireResult> {
  if (active) {
    const holder = describeHolder(input.userId, input.userRole)!;

    // Record the refusal — this is the row that explains a support ticket.
    recordBlockedAttempt(input, holder);
    createAuditLog({
      userId: input.userId,
      siteId: input.siteId,
      action: 'hilight.session_blocked',
      entityType: 'device',
      entityId: input.deviceId,
      details: {
        held_by: holder.user_email,
        held_device: holder.device_slug,
        seconds_idle: holder.seconds_idle,
      },
      ipAddress: input.ipAddress || undefined,
    });

    return { ok: false, reason: 'busy', holder };
  }

  const now = Date.now();
  const session: ActiveSession = {
    id: crypto.randomUUID(),
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    deviceSlug: input.deviceSlug,
    siteId: input.siteId,
    userId: input.userId,
    userName: input.userName,
    userEmail: input.userEmail,
    userRole: input.userRole,
    mode: input.mode,
    screenIndex: input.screenIndex,
    phase: 'pending',
    adminToken: crypto.randomBytes(32).toString('base64url'),
    agentToken: crypto.randomBytes(32).toString('base64url'),
    startedAt: now,
    connectedAt: null,
    lastActivityAt: now,
    lastAgentAt: now,
    firstFrameAt: null,
    adminAttached: false,
    agentAttached: false,
    adminDroppedAt: null,
    agentVersion: getAgentClient(input.deviceId)?.agentVersion || null,
    ipAddress: normalizeIp(input.ipAddress),
    userAgent: input.userAgent ? input.userAgent.slice(0, 500) : null,
    counters: emptyCounters(),
  };

  // Take the in-memory lock first — it is the real lock, and holding it across
  // the INSERT is what makes two concurrent acquires impossible.
  active = session;

  try {
    const db = getDb();
    await db('hilight_sessions').insert({
      id: session.id,
      device_id: session.deviceId,
      site_id: session.siteId,
      user_id: session.userId,
      user_name: session.userName,
      user_email: session.userEmail,
      mode: session.mode,
      screen_index: session.screenIndex,
      status: 'pending',
      started_at: new Date(session.startedAt),
      ip_address: session.ipAddress,
      user_agent: session.userAgent,
      agent_version: session.agentVersion,
      is_active_lock: true,
    });
  } catch (err) {
    active = null;
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      // The bug-catcher fired: a row claims the lock but memory doesn't.
      console.error(
        '[HiLight] LOCK CONFLICT — a hilight_sessions row is marked active but no ' +
        'in-memory session exists. This should be impossible; clearing the stale row.'
      );
      try {
        const db = getDb();
        await db('hilight_sessions')
          .where({ is_active_lock: true })
          .update({
            status: 'ended',
            end_reason: 'server_restart',
            ended_at: db.fn.now(),
            is_active_lock: null,
          });
      } catch (cleanupErr) {
        console.error('[HiLight] Stale-lock cleanup failed:', cleanupErr);
      }
      return { ok: false, reason: 'lock_conflict' };
    }
    console.error('[HiLight] Failed to record session:', err);
    return { ok: false, reason: 'lock_conflict' };
  }

  // Fire-and-forget: never await agent readiness here. Waiting would collide
  // with the 30s Express timeout and hand the client a 408 for a session it
  // can't see. The reaper resolves a wedged agent at CONNECT_TIMEOUT_MS.
  sendCommandToAgent(session.deviceId, {
    type: 'command',
    payload: {
      id: crypto.randomUUID(),
      command: 'hilight:start',
      args: {
        sessionId: session.id,
        token: session.agentToken,
        mode: session.mode,
        screenIndex: session.screenIndex,
      },
    },
    timestamp: Date.now(),
  });

  createAuditLog({
    userId: session.userId,
    siteId: session.siteId,
    action: 'hilight.session_started',
    entityType: 'device',
    entityId: session.deviceId,
    details: {
      session_id: session.id,
      mode: session.mode,
      screen_index: session.screenIndex,
      device_slug: session.deviceSlug,
    },
    ipAddress: session.ipAddress || undefined,
  });

  console.log(
    `[HiLight] Session ${session.id.slice(0, 8)} acquired by ${session.userEmail} ` +
    `on ${session.deviceSlug} (${session.mode})`
  );

  return { ok: true, session };
}

/**
 * End the active session and free the lock. Safe to call repeatedly and from
 * any path (explicit release, reaper, agent disconnect, shutdown).
 */
export async function endSession(
  reason: EndReason,
  opts: { byUserId?: string; byUserEmail?: string; sessionId?: string } = {}
): Promise<boolean> {
  const session = active;
  if (!session) return false;
  if (opts.sessionId && opts.sessionId !== session.id) return false;
  if (session.phase === 'ending') return false;

  session.phase = 'ending';
  active = null;

  const endedAt = Date.now();
  const durationMs = endedAt - session.startedAt;

  // Tell the kiosk to stop capturing before tearing the sockets down, so it
  // doesn't keep encoding frames into a socket that no longer exists.
  sendCommandToAgent(session.deviceId, {
    type: 'command',
    payload: {
      id: crypto.randomUUID(),
      command: 'hilight:stop',
      args: { sessionId: session.id, reason },
    },
    timestamp: Date.now(),
  });

  if (transport) {
    try {
      transport.notifyAdmin(session.id, { type: 'hilight:ended', payload: { reason } });
      transport.closeAdmin(session.id, 4008, reason);
      transport.closeAgent(session.id, 4008, reason);
    } catch (err) {
      console.error('[HiLight] Transport teardown error:', err);
    }
  }

  try {
    const db = getDb();
    await db('hilight_sessions')
      .where({ id: session.id })
      .update({
        status: 'ended',
        end_reason: reason,
        ended_at: new Date(endedAt),
        connected_at: session.connectedAt ? new Date(session.connectedAt) : null,
        duration_ms: durationMs,
        is_active_lock: null,
        ...session.counters,
      });
  } catch (err) {
    console.error('[HiLight] Failed to close session row:', err);
  }

  createAuditLog({
    userId: opts.byUserId || session.userId,
    siteId: session.siteId,
    action: reason === 'force_released' ? 'hilight.session_force_released' : 'hilight.session_ended',
    entityType: 'device',
    entityId: session.deviceId,
    details: {
      session_id: session.id,
      reason,
      duration_ms: durationMs,
      device_slug: session.deviceSlug,
      held_by: session.userEmail,
      ...(opts.byUserEmail ? { released_by: opts.byUserEmail } : {}),
      frames: session.counters.frame_count,
      dropped: session.counters.dropped_frame_count,
      bytes: session.counters.bytes_sent,
      inputs: session.counters.input_event_count,
    },
  });

  console.log(
    `[HiLight] Session ${session.id.slice(0, 8)} ended (${reason}) after ` +
    `${Math.round(durationMs / 1000)}s — ${session.counters.frame_count} frames, ` +
    `${session.counters.dropped_frame_count} dropped`
  );

  return true;
}

// --- Session state transitions, driven by the relay ---

export function markAdminAttached(sessionId: string): void {
  if (!active || active.id !== sessionId) return;

  // Reattaching inside the grace window: the kiosk was told to pause when the
  // socket dropped, so without an explicit resume it would sit there with no
  // capture source and the admin would stare at a frozen last frame.
  const wasPaused = active.adminDroppedAt !== null;

  active.adminAttached = true;
  active.adminDroppedAt = null;
  active.lastActivityAt = Date.now();

  if (wasPaused) {
    sendCommandToAgent(active.deviceId, {
      type: 'command',
      payload: { id: crypto.randomUUID(), command: 'hilight:resume', args: { sessionId } },
      timestamp: Date.now(),
    });
  }

  promoteIfConnected();
}

export function markAdminDetached(sessionId: string): void {
  if (!active || active.id !== sessionId) return;
  active.adminAttached = false;
  active.adminDroppedAt = Date.now();
  // Stop the kiosk encoding immediately; the reaper decides whether the admin
  // reattaches inside DISCONNECT_GRACE_MS or the session dies.
  sendCommandToAgent(active.deviceId, {
    type: 'command',
    payload: { id: crypto.randomUUID(), command: 'hilight:pause', args: { sessionId } },
    timestamp: Date.now(),
  });
}

export function markAgentAttached(sessionId: string): void {
  if (!active || active.id !== sessionId) return;
  active.agentAttached = true;
  active.lastAgentAt = Date.now();
  promoteIfConnected();
}

export function markAgentDetached(sessionId: string): void {
  if (!active || active.id !== sessionId) return;
  active.agentAttached = false;
  void endSession('agent_disconnect', { sessionId });
}

function promoteIfConnected(): void {
  if (!active || active.phase !== 'pending') return;
  if (!active.adminAttached || !active.agentAttached) return;

  active.phase = 'active';
  active.connectedAt = Date.now();
  active.lastActivityAt = Date.now();
  active.lastAgentAt = Date.now();

  const db = getDb();
  db('hilight_sessions')
    .where({ id: active.id })
    .update({ status: 'active', connected_at: new Date(active.connectedAt) })
    .catch((err: unknown) => console.error('[HiLight] Failed to mark session active:', err));

  console.log(`[HiLight] Session ${active.id.slice(0, 8)} connected end-to-end`);
}

/** Bumps the idle clock. Called for input events and admin heartbeats only. */
export function noteActivity(sessionId: string): void {
  if (!active || active.id !== sessionId) return;
  active.lastActivityAt = Date.now();
}

/**
 * First picture frame. Stamped once; it is what proves the agent can actually
 * capture, as opposed to merely having connected its socket.
 */
export function noteFirstFrame(sessionId: string): void {
  if (!active || active.id !== sessionId) return;
  if (active.firstFrameAt === null) active.firstFrameAt = Date.now();
}

/** Frames and agent pongs — proof of life, but deliberately NOT idle activity. */
export function noteAgentAlive(sessionId: string): void {
  if (!active || active.id !== sessionId) return;
  active.lastAgentAt = Date.now();
}

/**
 * Send an instruction to the session's agent from outside the relay.
 *
 * Only file pushes need this: they begin as an HTTP upload, not as anything the
 * admin socket said, so there is no message to forward. Returns false when the
 * agent isn't attached, which the caller reports rather than swallowing.
 */
export function notifyAgent(sessionId: string, message: Record<string, unknown>): boolean {
  if (!transport) return false;
  if (!active || active.id !== sessionId) return false;
  return transport.notifyAgent(sessionId, message);
}

export function bumpCounters(sessionId: string, delta: Partial<SessionCounters>): void {
  if (!active || active.id !== sessionId) return;
  for (const [key, value] of Object.entries(delta) as [keyof SessionCounters, number][]) {
    if (typeof value === 'number') {
      active.counters[key] += value;
    }
  }
}

export function setSessionMode(sessionId: string, mode: HilightMode): void {
  if (!active || active.id !== sessionId) return;
  if (active.mode === mode) return;
  active.mode = mode;
  active.counters.mode_switch_count += 1;
  active.lastActivityAt = Date.now();
}

export function setSessionScreen(sessionId: string, screenIndex: number): void {
  if (!active || active.id !== sessionId) return;
  if (active.screenIndex === screenIndex) return;
  active.screenIndex = screenIndex;
  active.counters.screen_switch_count += 1;
  active.lastActivityAt = Date.now();
}

/** Token check for an incoming relay socket. Constant-time. */
export function verifyRelayToken(
  sessionId: string,
  token: string,
  side: 'admin' | 'agent'
): boolean {
  if (!active || active.id !== sessionId) return false;
  const expected = side === 'admin' ? active.adminToken : active.agentToken;
  return timingSafeEqualStr(expected, token);
}

// --- Reaper ---

function runReaper(): void {
  const session = active;
  if (!session || session.phase === 'ending') return;

  const now = Date.now();

  if (session.phase === 'pending' && now - session.startedAt > CONNECT_TIMEOUT_MS) {
    void endSession('connect_timeout');
    return;
  }

  if (
    session.adminDroppedAt !== null &&
    now - session.adminDroppedAt > DISCONNECT_GRACE_MS
  ) {
    void endSession('admin_disconnect');
    return;
  }

  if (session.phase === 'active') {
    // Both sockets are up but the agent has never sent a picture. Ending is far
    // kinder than a spinner that never resolves, and the reason names the real
    // problem, which is almost always no capture mode on the device.
    if (
      session.firstFrameAt === null &&
      session.connectedAt !== null &&
      now - session.connectedAt > READY_TIMEOUT_MS
    ) {
      void endSession('no_frames');
      return;
    }

    if (now - session.lastActivityAt > IDLE_TIMEOUT_MS) {
      void endSession('idle_timeout');
      return;
    }
    if (session.agentAttached && now - session.lastAgentAt > AGENT_STALE_MS) {
      void endSession('agent_error');
    }
  }
}

// --- Persistence helpers ---

function recordBlockedAttempt(input: AcquireInput, holder: HolderInfo): void {
  const db = getDb();
  db('hilight_sessions')
    .insert({
      device_id: input.deviceId,
      site_id: input.siteId,
      user_id: input.userId,
      user_name: input.userName,
      user_email: input.userEmail,
      mode: input.mode,
      screen_index: input.screenIndex,
      status: 'blocked',
      end_reason: 'device_busy',
      started_at: db.fn.now(),
      ended_at: db.fn.now(),
      duration_ms: 0,
      ip_address: normalizeIp(input.ipAddress),
      user_agent: input.userAgent ? input.userAgent.slice(0, 500) : null,
      details: JSON.stringify({
        blocked_by_session: holder.session_id,
        blocked_by_user: holder.user_email,
        blocked_by_device: holder.device_slug,
      }),
      is_active_lock: null,
    })
    .catch((err: unknown) => console.error('[HiLight] Failed to record blocked attempt:', err));
}

async function pruneOldSessions(): Promise<void> {
  try {
    const db = getDb();
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const deleted = await db('hilight_sessions')
      .where('started_at', '<', cutoff)
      .whereNotNull('ended_at')
      .del();
    if (deleted > 0) {
      console.log(`[HiLight] Pruned ${deleted} session(s) older than ${RETENTION_DAYS} days`);
    }
  } catch (err) {
    console.error('[HiLight] Retention prune failed:', err);
  }
}

// --- Small utilities ---

function emptyCounters(): SessionCounters {
  return {
    frame_count: 0,
    dropped_frame_count: 0,
    bytes_sent: 0,
    input_event_count: 0,
    clipboard_sync_count: 0,
    file_transfer_count: 0,
    file_transfer_bytes: 0,
    screen_switch_count: 0,
    mode_switch_count: 0,
  };
}

/** Express hands back `::ffff:1.2.3.4` behind a proxy; INET accepts it, but the
 *  plain v4 form is what the rest of the admin UI shows. */
function normalizeIp(ip?: string | null): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  if (!trimmed) return null;
  const mapped = trimmed.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return mapped ? mapped[1] : trimmed;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
