/// <reference path="../types/express.d.ts" />
import { Router } from 'express';
import crypto from 'crypto';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { getDb } from '../lib/db.js';
import { NotFoundError, ForbiddenError } from '../lib/errors.js';
import { sendSuccess, sendCreated, sendError } from '../lib/response.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { authUser, authUserOrDevice, requireRole } from '../middleware/auth.js';
import { createAuditLog } from '../services/auditLog.js';
import { getStorage } from '../services/storageBackend.js';
import { getAgentClient, sendCommandToAgentWithResponse } from '../services/agentWs.js';
import {
  acquireSession,
  endSession,
  getActiveSession,
  describeHolder,
  notifyAgent,
  bumpCounters,
  FORCE_RELEASE_MIN_IDLE_S,
  IDLE_TIMEOUT_MS,
  HEARTBEAT_MS,
  type HilightMode,
} from '../services/hilightSession.js';

const router = Router();

/** Matches the agent's own sandbox cap, so a rejection happens here rather
 *  than after 100 MB has crossed the network twice. */
const MAX_TRANSFER_BYTES = 100 * 1024 * 1024;
const TRANSFER_PREFIX = 'hilight-transfers';

const transferUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_TRANSFER_BYTES, files: 1 },
});

/**
 * Pushed files, keyed by a single-use id.
 *
 * In memory alongside the session lock, deliberately: a transfer only makes
 * sense while its session exists, and a row surviving a container restart would
 * leave an orphaned object nobody deletes.
 */
interface PendingTransfer {
  id: string;
  sessionId: string;
  deviceId: string;
  key: string;
  name: string;
  size: number;
  sha256: string;
  createdAt: number;
}

const pendingTransfers = new Map<string, PendingTransfer>();
/** A push the agent never collected is rubbish after this. */
const TRANSFER_TTL_MS = 30 * 60 * 1000;

function reapTransfers(): void {
  const cutoff = Date.now() - TRANSFER_TTL_MS;
  for (const [id, transfer] of pendingTransfers) {
    if (transfer.createdAt >= cutoff) continue;
    pendingTransfers.delete(id);
    void getStorage()
      .deleteFile(transfer.key)
      .catch(() => undefined);
  }
}

/** Strip a browser-supplied filename down to something safe to echo and store.
 *  The agent re-validates independently — this is not the only guard. */
function safeName(raw: string): string {
  const leaf = path.basename(String(raw || '').replace(/\\/g, '/')).trim();
  // Windows-illegal characters plus control bytes. The colon matters most: it
  // is what turns "notes.txt:hidden.exe" into an NTFS alternate data stream.
  const cleaned = leaf.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  return cleaned.slice(0, 200) || 'file';
}

// --- Helpers ---

/**
 * Check that the authenticated user has access to the given site.
 * Super admins always pass; others must have the site in their site_ids.
 * (Copied from routes/agentCommands.ts to keep the helper local.)
 */
function checkSiteAccess(
  req: Express.Request & { user?: { role: string; site_ids: string[] | null } },
  siteId: string
): void {
  if (req.user?.role === 'super_admin') return;
  if (!req.user?.site_ids || !req.user.site_ids.includes(siteId)) {
    throw new ForbiddenError('No access to this site');
  }
}

const CONTROL_ROLES = ['super_admin', 'site_admin', 'operator'];

const startSessionSchema = z.object({
  mode: z.enum(['cdp', 'desktop']).optional(),
  screen_index: z.coerce.number().int().min(0).max(15).optional(),
});

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(200).optional(),
});

// --- Device-scoped routes (mounted under /api/devices) ---

/**
 * POST /api/devices/:id/hilight/session
 * Acquire the one server-wide HiLight session for this device.
 * 409 when someone else holds it — the body names the holder so the UI can
 * offer "go to session" or "force end" instead of a dead end.
 */
router.post(
  '/:id/hilight/session',
  authUser,
  requireRole(CONTROL_ROLES),
  validateBody(startSessionSchema),
  async (req, res, next) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const db = getDb();

      const device = await db('devices')
        .select('id', 'site_id', 'slug', 'display_name', 'agent_connected')
        .where({ id })
        .first();
      if (!device) {
        throw new NotFoundError('Device', id);
      }
      checkSiteAccess(req, device.site_id);

      if (!device.agent_connected) {
        sendError(res, 400, 'Agent is not connected to this device', 'AGENT_NOT_CONNECTED');
        return;
      }

      const body = req.body as { mode?: HilightMode; screen_index?: number };

      const result = await acquireSession({
        deviceId: device.id,
        siteId: device.site_id,
        deviceName: device.display_name || device.slug,
        deviceSlug: device.slug,
        userId: req.user!.id,
        userName: req.user!.name,
        userEmail: req.user!.email,
        userRole: req.user!.role,
        mode: body.mode || 'cdp',
        screenIndex: body.screen_index ?? 0,
        ipAddress: req.ip || req.socket.remoteAddress || null,
        userAgent: req.headers['user-agent'] || null,
      });

      if (!result.ok) {
        if (result.reason === 'busy') {
          sendError(
            res,
            409,
            `A remote session is already running on ${result.holder.device_name}`,
            'HILIGHT_BUSY',
            { session: result.holder }
          );
          return;
        }
        sendError(
          res,
          503,
          'Could not take the remote session lock — try again in a moment',
          'HILIGHT_LOCK_CONFLICT'
        );
        return;
      }

      const { session } = result;
      sendCreated(res, {
        session_id: session.id,
        device_id: session.deviceId,
        device_name: session.deviceName,
        device_slug: session.deviceSlug,
        mode: session.mode,
        screen_index: session.screenIndex,
        status: session.phase,
        started_at: new Date(session.startedAt).toISOString(),
        // Single-purpose relay credential. Not the admin JWT: it is scoped to
        // this session, dies with it, and never carries site or role claims.
        relay_token: session.adminToken,
        relay_path: '/ws/hilight',
        heartbeat_ms: HEARTBEAT_MS,
        idle_timeout_ms: IDLE_TIMEOUT_MS,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/devices/:id/hilight/session
 * End your own session. Super admins may end anyone's.
 */
router.delete(
  '/:id/hilight/session',
  authUser,
  requireRole(CONTROL_ROLES),
  async (req, res, next) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const session = getActiveSession();

      if (!session || session.deviceId !== id) {
        sendSuccess(res, { ended: false, reason: 'no_active_session' });
        return;
      }

      const isOwner = session.userId === req.user!.id;
      if (!isOwner && req.user!.role !== 'super_admin') {
        throw new ForbiddenError('This session belongs to another user');
      }

      const ended = await endSession(isOwner ? 'user_ended' : 'force_released', {
        sessionId: session.id,
        byUserId: req.user!.id,
        byUserEmail: req.user!.email,
      });

      sendSuccess(res, { ended, session_id: session.id });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/devices/:id/hilight/capabilities
 * What HiLight can actually do on this device right now. Reports rather than
 * assumes: per-device agent.config.json is preserved across updates, so an
 * older kiosk may not expose CDP at all.
 */
router.get('/:id/hilight/capabilities', authUser, async (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const db = getDb();

    const device = await db('devices')
      .select('id', 'site_id', 'slug', 'agent_connected', 'agent_version', 'config')
      .where({ id })
      .first();
    if (!device) {
      throw new NotFoundError('Device', id);
    }
    checkSiteAccess(req, device.site_id);

    const client = getAgentClient(id);
    const config = typeof device.config === 'string' ? JSON.parse(device.config) : device.config || {};
    const capabilities = (client?.capabilities
      || config.agentCapabilities
      || {}) as Record<string, unknown>;
    const hilight = (capabilities.hilight as Record<string, unknown>) || null;

    const active = getActiveSession();

    sendSuccess(res, {
      agent_connected: !!device.agent_connected,
      agent_version: device.agent_version || client?.agentVersion || null,
      // null means "this agent predates HiLight" — the UI shows "update the
      // agent" rather than a broken connect button.
      hilight: hilight,
      detected_screens: config.detectedScreens || null,
      busy: !!active,
      busy_here: !!active && active.deviceId === id,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/devices/:id/hilight/sessions
 * Session history for this device, including blocked attempts.
 */
router.get(
  '/:id/hilight/sessions',
  authUser,
  requireRole(['super_admin', 'site_admin']),
  validateQuery(historyQuerySchema),
  async (req, res, next) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const db = getDb();

      const device = await db('devices').select('id', 'site_id').where({ id }).first();
      if (!device) {
        throw new NotFoundError('Device', id);
      }
      checkSiteAccess(req, device.site_id);

      const limit = (req.query as { limit?: number }).limit ?? 50;
      const rows = await db('hilight_sessions')
        .where({ device_id: id })
        .orderBy('started_at', 'desc')
        .limit(limit)
        .select(
          'id',
          'user_name',
          'user_email',
          'mode',
          'screen_index',
          'status',
          'end_reason',
          'started_at',
          'connected_at',
          'ended_at',
          'duration_ms',
          'frame_count',
          'dropped_frame_count',
          'bytes_sent',
          'input_event_count',
          'ip_address'
        );

      sendSuccess(res, rows);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/devices/:id/hilight/files
 * Push a file to the device's HiLight transfer directory.
 *
 * The bytes take the HTTP path, not the relay: a 100 MB upload interleaved
 * with video would either stall the stream or blow the socket buffer, and file
 * chunks are deliberately exempt from the relay's drop-don't-queue rule. Only
 * a pointer travels on the relay; the agent then downloads it with its own
 * device credentials, exactly as it already does for its own updates.
 */
router.post(
  '/:id/hilight/files',
  authUser,
  requireRole(CONTROL_ROLES),
  transferUpload.single('file'),
  async (req, res, next) => {
    try {
      reapTransfers();
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const file = req.file;
      if (!file) {
        sendError(res, 400, 'No file was uploaded', 'NO_FILE');
        return;
      }

      const db = getDb();
      const device = await db('devices').select('id', 'site_id', 'slug').where({ id }).first();
      if (!device) {
        throw new NotFoundError('Device', id);
      }
      checkSiteAccess(req, device.site_id);

      const session = getActiveSession();
      // Transfers ride the session on purpose: holding the one lock is the
      // proof that this user is currently entitled to touch this machine.
      if (!session || session.deviceId !== id) {
        sendError(
          res,
          409,
          'Start a remote session on this device before sending it a file',
          'HILIGHT_NO_SESSION'
        );
        return;
      }
      if (session.userId !== req.user!.id && req.user!.role !== 'super_admin') {
        throw new ForbiddenError('This session belongs to another user');
      }

      const transferId = crypto.randomUUID();
      const name = safeName(file.originalname);
      const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const key = path.posix.join(TRANSFER_PREFIX, transferId, name);

      await getStorage().storeFile(key, file.buffer);

      const transfer: PendingTransfer = {
        id: transferId,
        sessionId: session.id,
        deviceId: device.id,
        key,
        name,
        size: file.size,
        sha256,
        createdAt: Date.now(),
      };
      pendingTransfers.set(transferId, transfer);

      // A path, not a URL. `req.get('host')` is whatever *the admin's browser*
      // typed — "localhost:3401" on a dev box, a Tailscale name on a laptop —
      // and the kiosk resolving that fetches from itself, or from nothing. Only
      // the agent knows an address for this server that the agent can reach, so
      // it joins this onto its own configured serverUrl. The absolute form is
      // kept for agents built before this changed.
      const transferPath = `/api/hilight/transfer/${transferId}`;
      const base = `${req.protocol}://${req.get('host')}`;
      const delivered = notifyAgent(session.id, {
        type: 'hilight:file-push',
        payload: {
          path: transferPath,
          url: `${base}${transferPath}`,
          name,
          size: file.size,
          sha256,
        },
      });

      if (!delivered) {
        pendingTransfers.delete(transferId);
        await getStorage().deleteFile(key).catch(() => undefined);
        sendError(
          res,
          503,
          'The device is not attached to the session right now — try again in a moment',
          'HILIGHT_AGENT_DETACHED'
        );
        return;
      }

      bumpCounters(session.id, { file_transfer_count: 1, file_transfer_bytes: file.size });
      // Name and byte count only. The contents of a file an admin moved onto a
      // museum kiosk are not something to copy into audit_logs.
      createAuditLog({
        userId: req.user!.id,
        siteId: device.site_id,
        action: 'hilight.file_pushed',
        entityType: 'device',
        entityId: device.id,
        details: { session_id: session.id, name, size: file.size, sha256 },
        ipAddress: req.ip,
      });

      sendCreated(res, { transfer_id: transferId, name, size: file.size, sha256 });
    } catch (err) {
      next(err);
    }
  }
);

// --- Global routes (mounted under /api/hilight) ---

export const hilightGlobalRouter = Router();

/**
 * GET /api/hilight/transfer/:transferId
 * The agent collects a pushed file. Single-use: the object is deleted as soon
 * as it has been handed over, so a leaked URL is worth nothing afterwards.
 *
 * authUserOrDevice rather than authDevice so an admin can verify a push by
 * hand; the transfer's own device binding is what actually scopes it.
 */
hilightGlobalRouter.get('/transfer/:transferId', authUserOrDevice, async (req, res, next) => {
  try {
    const transferId = Array.isArray(req.params.transferId)
      ? req.params.transferId[0]
      : req.params.transferId;
    const transfer = pendingTransfers.get(transferId);
    if (!transfer) {
      sendError(res, 404, 'Transfer not found or already collected', 'NOT_FOUND');
      return;
    }

    if (req.device && req.device.id !== transfer.deviceId) {
      throw new ForbiddenError('This transfer belongs to another device');
    }

    const storage = getStorage();
    if (!(await storage.fileExists(transfer.key))) {
      pendingTransfers.delete(transferId);
      sendError(res, 404, 'Transfer payload is missing', 'FILE_MISSING');
      return;
    }

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${transfer.name}"`);
    res.setHeader('Content-Length', String(transfer.size));

    const stream = await storage.getFileStream(transfer.key);
    stream.pipe(res);

    // Only the device collecting it consumes the transfer; an admin peeking
    // must not delete the copy the kiosk is about to fetch.
    if (req.device) {
      res.on('finish', () => {
        pendingTransfers.delete(transferId);
        void storage.deleteFile(transfer.key).catch(() => undefined);
      });
    }
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/hilight/session
 * Who, if anyone, holds the one session. Every authenticated user may ask —
 * this is what drives the fleet-wide "in use by X" banner.
 */
hilightGlobalRouter.get('/session', authUser, (req, res, next) => {
  try {
    const holder = describeHolder(req.user?.id, req.user?.role);
    sendSuccess(res, {
      active: !!holder,
      session: holder,
      force_release_min_idle_seconds: FORCE_RELEASE_MIN_IDLE_S,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/hilight/force-release
 * Break a session someone else left open. Super admins always may; everyone
 * else must wait until the holder has been idle FORCE_RELEASE_MIN_IDLE_S, so
 * this can't be used to snipe an active session out from under a colleague.
 */
hilightGlobalRouter.post(
  '/force-release',
  authUser,
  requireRole(CONTROL_ROLES),
  async (req, res, next) => {
    try {
      const session = getActiveSession();
      if (!session) {
        sendSuccess(res, { released: false, reason: 'no_active_session' });
        return;
      }

      checkSiteAccess(req, session.siteId);

      const isSelf = session.userId === req.user!.id;
      const secondsIdle = Math.floor((Date.now() - session.lastActivityAt) / 1000);

      if (!isSelf && req.user!.role !== 'super_admin' && secondsIdle < FORCE_RELEASE_MIN_IDLE_S) {
        sendError(
          res,
          409,
          `${session.userName} is actively using this session — force-release is available ` +
            `after ${FORCE_RELEASE_MIN_IDLE_S}s of inactivity`,
          'HILIGHT_HOLDER_ACTIVE',
          { session: describeHolder(req.user?.id, req.user?.role) }
        );
        return;
      }

      const released = await endSession(isSelf ? 'user_ended' : 'force_released', {
        sessionId: session.id,
        byUserId: req.user!.id,
        byUserEmail: req.user!.email,
      });

      sendSuccess(res, { released, session_id: session.id });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/hilight/diagnose
 * Ask a device's agent what it can see (Chrome ports, helper status, screens)
 * without taking the lock. Useful when a connect attempt fails.
 */
const diagnoseSchema = z.object({
  device_id: z.string().uuid(),
  command: z.enum([
    'hilight:status',
    'hilight:screens',
    'hilight:helper-install',
    'hilight:helper-status',
    'hilight:helper-restart',
    'hilight:abort',
  ]),
});

hilightGlobalRouter.post(
  '/diagnose',
  authUser,
  requireRole(CONTROL_ROLES),
  validateBody(diagnoseSchema),
  async (req, res, next) => {
    try {
      const { device_id, command } = req.body as { device_id: string; command: string };
      const db = getDb();

      const device = await db('devices')
        .select('id', 'site_id', 'agent_connected')
        .where({ id: device_id })
        .first();
      if (!device) {
        throw new NotFoundError('Device', device_id);
      }
      checkSiteAccess(req, device.site_id);

      if (!device.agent_connected) {
        sendError(res, 400, 'Agent is not connected to this device', 'AGENT_NOT_CONNECTED');
        return;
      }

      const commandId = crypto.randomUUID();
      try {
        const result = await sendCommandToAgentWithResponse(
          device_id,
          commandId,
          {
            type: 'command',
            payload: { id: commandId, command },
            timestamp: Date.now(),
          },
          15_000
        );
        sendSuccess(res, { command, result });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Command failed';
        sendError(res, 504, message, 'COMMAND_TIMEOUT');
      }
    } catch (err) {
      next(err);
    }
  }
);

export default router;
