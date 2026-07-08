/// <reference path="../types/express.d.ts" />
import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { getDb } from '../lib/db.js';
import { NotFoundError, ForbiddenError, ValidationError } from '../lib/errors.js';
import { sendSuccess, sendCreated, sendError } from '../lib/response.js';
import { authUser, requireRole } from '../middleware/auth.js';
import { createUploadMiddleware } from '../middleware/upload.js';
import { resolveUploadType, getResponseContentType } from '../lib/contentFiles.js';
import { getStorage } from '../services/storageBackend.js';
import { computeHash } from '../services/storage.js';
import { createAuditLog } from '../services/auditLog.js';
import { publishAudioCommand, isMqttConnected } from '../services/mqttClient.js';

const router = Router();

// Audio files for a museum kiosk are small; 64 MB is plenty and bounds abuse.
const upload = createUploadMiddleware({ maxSize: 64 * 1024 * 1024 });

// Firmware .bin isn't in the audio MIME allowlist, so OTA needs its own multer.
const otaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 16 * 1024 * 1024 },
});

// Known firmware variants — check the more specific one first (it is a prefix).
const KNOWN_VARIANTS = ['monophone_btn', 'monophone'] as const;
const FIRMWARE_FILE_RE = /^[A-Za-z0-9._-]+\.bin$/;

function parseVariantFromFilename(name: string): string | null {
  const lower = name.toLowerCase();
  for (const v of KNOWN_VARIANTS) {
    if (lower.startsWith(`${v}-`)) return v;
  }
  return null;
}

// --- Helpers ---

/**
 * Check that the authenticated user has access to the given site.
 * Super admins always pass; others must have the site in their site_ids.
 * (Copied from routes/devices.ts to keep the helper local.)
 */
function checkSiteAccess(
  req: Express.Request & { user?: { role: string; site_ids: string[] | null } },
  siteId: string,
): void {
  if (req.user?.role === 'super_admin') return;
  if (!req.user?.site_ids || !req.user.site_ids.includes(siteId)) {
    throw new ForbiddenError('No access to this site');
  }
}

/** Strip an IPv4-mapped IPv6 prefix so req.ip compares to a stored INET address. */
function normalizeIp(ip: string | undefined): string {
  if (!ip) return '';
  return ip.indexOf('::ffff:') === 0 ? ip.substring(7) : ip;
}

/**
 * True for loopback / RFC1918 / link-local / IPv6 ULA addresses.
 * Behind Docker Desktop's userland proxy (bridge networking) every LAN client
 * appears as the bridge gateway (e.g. 172.17.0.1), so the device's real IP is
 * not visible. We therefore authorize the blob pull when the source is on a
 * private/LAN address (the deployment is LAN-only and the URL carries the
 * unguessable device UUID). Public/internet sources are still rejected.
 * On the Linux prod server (host networking) the exact device IP also matches.
 */
function isPrivateOrLoopback(ip: string): boolean {
  if (!ip) return false;
  if (ip === '::1') return true;
  if (/^127\./.test(ip)) return true;
  if (/^10\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  if (/^169\.254\./.test(ip)) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m) {
    const octet = parseInt(m[1], 10);
    if (octet >= 16 && octet <= 31) return true;
  }
  const low = ip.toLowerCase();
  return low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80');
}

function parseConfig(device: Record<string, unknown>): Record<string, unknown> {
  try {
    return typeof device.config === 'string'
      ? JSON.parse(device.config)
      : ((device.config as Record<string, unknown>) || {});
  } catch {
    return {};
  }
}

/** Load an esp32_audio device by id, enforce site access, and parse its config. */
async function loadAudioDevice(
  req: Request,
  id: string,
): Promise<{ device: Record<string, unknown>; config: Record<string, unknown> }> {
  const db = getDb();
  const device = await db('devices').where({ id }).first();
  if (!device) throw new NotFoundError('Device', id);
  if (device.type !== 'esp32_audio') {
    throw new ValidationError('Device is not an ESP32 audio device');
  }
  checkSiteAccess(req, String(device.site_id));
  return { device, config: parseConfig(device) };
}

/**
 * LAN authorization for device-facing downloads (audio blob + firmware).
 * Allows the exact device IP (prod host networking) OR any private/LAN source
 * (Docker Desktop NATs every LAN client to the bridge gateway). Public sources
 * are rejected.
 */
function isLanRequest(req: Request, deviceIp?: string | null): boolean {
  const requestIp = normalizeIp(req.ip || req.socket.remoteAddress || undefined);
  if (deviceIp && requestIp === String(deviceIp)) return true;
  return isPrivateOrLoopback(requestIp);
}

/** Stream a stored object with ETag + HTTP Range support (throws NotFound if absent). */
async function streamKey(
  req: Request,
  res: Response,
  key: string,
  contentType: string,
): Promise<void> {
  const storage = getStorage();
  if (!(await storage.fileExists(key))) {
    throw new NotFoundError('File', key);
  }
  const stats = await storage.getFileStats(key);
  const fileSize = stats.size;
  const etag = `"${stats.mtime.getTime()}-${fileSize}"`;

  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', etag);

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunkSize = end - start + 1;

    if (start >= fileSize || end >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', chunkSize);
    const stream = await storage.getFileStreamRange(key, start, end);
    stream.pipe(res);
  } else {
    res.setHeader('Content-Length', fileSize);
    const stream = await storage.getFileStream(key);
    stream.pipe(res);
  }
}

// --- Routes ---

/**
 * GET /api/audio/devices/:id/files
 * "Fetch" — return the cached SD inventory immediately and ask the device to
 * re-scan so a fresh inventory arrives over MQTT (pushed live to admins).
 */
router.get(
  '/devices/:id/files',
  authUser,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { device, config } = await loadAudioDevice(req, String(req.params.id));

      let scanRequested = false;
      if (isMqttConnected()) {
        const cmdId = publishAudioCommand(String(device.ip_address), { action: 'scan' });
        scanRequested = cmdId !== null;
      }

      sendSuccess(res, {
        files: config.audioInventory ?? [],
        currentTransfer: config.currentTransfer ?? null,
        scanRequested,
        mqttConnected: isMqttConnected(),
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/audio/devices/:id/status
 * Latest heartbeat/status for the device (from devices.config.lastStatus).
 */
router.get(
  '/devices/:id/status',
  authUser,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { device, config } = await loadAudioDevice(req, String(req.params.id));
      sendSuccess(res, {
        id: device.id,
        status: device.status,
        last_seen: device.last_seen,
        ip_address: device.ip_address,
        lastStatus: config.lastStatus ?? null,
        currentTransfer: config.currentTransfer ?? null,
        otaTransfer: config.otaTransfer ?? null,
      });
    } catch (err) {
      next(err);
    }
  },
);

const uploadBodySchema = z.object({
  path: z.string().trim().min(1).max(512),
});

/**
 * POST /api/audio/devices/:id/upload
 * "Replace" — store the new file, then tell the device (over MQTT) to pull it
 * from GET /api/audio/blob/:id, verify the sha256, and swap it on the SD card.
 */
router.post(
  '/devices/:id/upload',
  authUser,
  requireRole(['super_admin', 'site_admin', 'operator']),
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const { device } = await loadAudioDevice(req, id);

      const file = req.file;
      if (!file) throw new ValidationError('File is required');

      // Validate the file type (mp3/wav/etc.) and the SD destination path.
      const resolved = resolveUploadType({ filename: file.originalname, mimeType: file.mimetype });
      const { path: sdPath } = uploadBodySchema.parse(req.body);

      const db = getDb();
      const transferId = crypto.randomUUID();
      const storageKey = `audio/${id}/${transferId}/${resolved.filename}`;
      const sha256 = computeHash(file.buffer);
      const size = file.buffer.length;

      await getStorage().storeFile(storageKey, file.buffer);

      const currentTransfer = {
        transferId,
        path: sdPath,
        filename: resolved.filename,
        storageKey,
        sha256,
        size,
        status: 'pending',
        progress: 0,
        error: null,
      };
      await db('devices').where({ id }).update({
        config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [
          JSON.stringify({ currentTransfer }),
        ]),
      });

      createAuditLog({
        userId: req.user!.id,
        siteId: String(device.site_id),
        action: 'audio.replace',
        entityType: 'device',
        entityId: id,
        details: { transferId, path: sdPath, size },
        ipAddress: req.ip,
      });

      // The device pulls from a per-device blob URL that serves currentTransfer.
      const cmdId = publishAudioCommand(String(device.ip_address), {
        action: 'update_file',
        url: `/api/audio/blob/${id}`,
        path: sdPath,
        sha256,
        size,
        transferId,
      });

      if (cmdId === null) {
        // Blob + transfer are saved; the replace can be retried once MQTT is up.
        sendError(res, 503, 'MQTT broker unavailable; upload stored, replace not dispatched', 'MQTT_DOWN');
        return;
      }

      sendCreated(res, { ...currentTransfer, commandId: cmdId });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/audio/devices/:id/retry
 * Re-dispatch the stored in-flight transfer (blob already on the server) without
 * re-uploading. Useful after a transient device-side failure.
 */
router.post(
  '/devices/:id/retry',
  authUser,
  requireRole(['super_admin', 'site_admin', 'operator']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const { device, config } = await loadAudioDevice(req, id);
      const t = config.currentTransfer as Record<string, unknown> | null | undefined;
      if (!t || typeof t.storageKey !== 'string') {
        throw new ValidationError('No transfer to retry');
      }

      const db = getDb();
      const reset = { ...t, status: 'pending', progress: 0, error: null };
      await db('devices').where({ id }).update({
        config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [
          JSON.stringify({ currentTransfer: reset }),
        ]),
      });

      const cmdId = publishAudioCommand(String(device.ip_address), {
        action: 'update_file',
        url: `/api/audio/blob/${id}`,
        path: t.path,
        sha256: t.sha256,
        size: t.size,
        transferId: t.transferId,
      });
      if (cmdId === null) {
        sendError(res, 503, 'MQTT broker unavailable', 'MQTT_DOWN');
        return;
      }
      sendSuccess(res, { ...reset, commandId: cmdId });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/audio/devices/:id/transfer/dismiss
 * Clear a finished/errored transfer from the device record so the admin UI can
 * dismiss a stuck error banner.
 */
router.post(
  '/devices/:id/transfer/dismiss',
  authUser,
  requireRole(['super_admin', 'site_admin', 'operator']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      await loadAudioDevice(req, id);
      const db = getDb();
      await db('devices').where({ id }).update({
        config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [
          JSON.stringify({ currentTransfer: null }),
        ]),
      });
      sendSuccess(res, { ok: true });
    } catch (err) {
      next(err);
    }
  },
);

const commandBodySchema = z
  .object({
    action: z.enum(['scan', 'delete_file']),
    path: z.string().trim().min(1).max(512).optional(),
  })
  .refine((v) => v.action !== 'delete_file' || !!v.path, {
    message: 'path is required for delete_file',
  });

/**
 * POST /api/audio/devices/:id/command
 * Passthrough for simple device commands. NOTE: `delete_file` requires firmware
 * support (the ESP must handle the delete_file action and re-publish inventory).
 */
router.post(
  '/devices/:id/command',
  authUser,
  requireRole(['super_admin', 'site_admin', 'operator']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const { device } = await loadAudioDevice(req, id);
      const body = commandBodySchema.parse(req.body);

      const cmd: Record<string, unknown> =
        body.action === 'delete_file'
          ? { action: 'delete_file', path: body.path }
          : { action: 'scan' };
      const cmdId = publishAudioCommand(String(device.ip_address), cmd);
      if (cmdId === null) {
        sendError(res, 503, 'MQTT broker unavailable', 'MQTT_DOWN');
        return;
      }

      createAuditLog({
        userId: req.user!.id,
        siteId: String(device.site_id),
        action: `audio.${body.action}`,
        entityType: 'device',
        entityId: id,
        details: { path: body.path },
        ipAddress: req.ip,
      });
      sendSuccess(res, { commandId: cmdId, delivered: true });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/audio/blob/:id
 * The ESP32 pulls the pending replacement here. Authorized by source IP:
 * the request must come from the device's own (static) IP. Supports Range.
 */
router.get(
  '/blob/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const db = getDb();
      const device = await db('devices').where({ id, type: 'esp32_audio' }).first();
      if (!device) throw new NotFoundError('Device', id);

      if (!isLanRequest(req, device.ip_address)) {
        throw new ForbiddenError('Blob download not permitted from this address');
      }

      const config = parseConfig(device);
      const transfer = config.currentTransfer as Record<string, unknown> | null | undefined;
      if (!transfer || typeof transfer.storageKey !== 'string') {
        throw new NotFoundError('Pending transfer', id);
      }
      const filename = typeof transfer.filename === 'string' ? transfer.filename : 'audio';
      await streamKey(req, res, transfer.storageKey, getResponseContentType(filename, 'audio'));
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/audio/devices/:id/ota
 * Upload a firmware .bin and flash it to this device. The .bin is stored in the
 * shared /firmware repo (served at /firmware/<name>) and an `ota` command is
 * published with the variant so the device can guard against a wrong image.
 */
router.post(
  '/devices/:id/ota',
  authUser,
  requireRole(['super_admin', 'site_admin', 'operator']),
  otaUpload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const { device } = await loadAudioDevice(req, id);

      const file = req.file;
      if (!file) throw new ValidationError('Firmware .bin is required');

      const safe = file.originalname.replace(/[^A-Za-z0-9._-]/g, '_');
      if (!FIRMWARE_FILE_RE.test(safe)) throw new ValidationError('Firmware must be a .bin file');

      const variant = parseVariantFromFilename(safe);
      if (!variant) {
        throw new ValidationError(
          'Firmware name must start with the variant, e.g. monophone_btn-1.1.0.bin',
        );
      }

      const sha256 = computeHash(file.buffer);
      const size = file.buffer.length;
      const storageKey = `firmware/${safe}`;
      const url = `/firmware/${safe}`;
      await getStorage().storeFile(storageKey, file.buffer);
      console.log(
        `[OTA] upload received: device=${id} ip=${device.ip_address} file=${safe} ` +
        `variant=${variant} size=${size} sha256=${sha256.slice(0, 16)}…`,
      );

      const otaTransfer = {
        filename: safe,
        variant,
        sha256,
        size,
        url,
        status: 'pending',
        progress: 0,
        error: null,
      };
      const db = getDb();
      await db('devices').where({ id }).update({
        config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [
          JSON.stringify({ otaTransfer }),
        ]),
      });

      createAuditLog({
        userId: req.user!.id,
        siteId: String(device.site_id),
        action: 'audio.ota',
        entityType: 'device',
        entityId: id,
        details: { filename: safe, variant, size },
        ipAddress: req.ip,
      });

      const cmdId = publishAudioCommand(String(device.ip_address), {
        action: 'ota',
        url,
        sha256,
        size,
        variant,
      });
      if (cmdId === null) {
        sendError(res, 503, 'MQTT broker unavailable; firmware stored, OTA not dispatched', 'MQTT_DOWN');
        return;
      }

      sendCreated(res, { ...otaTransfer, commandId: cmdId });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/audio/devices/:id/ota/cancel
 * Clear a stuck/finished OTA transfer from the device record (e.g. one queued
 * while the device was offline and never acked).
 */
router.post(
  '/devices/:id/ota/cancel',
  authUser,
  requireRole(['super_admin', 'site_admin', 'operator']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      await loadAudioDevice(req, id);
      const db = getDb();
      await db('devices').where({ id }).update({
        config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [
          JSON.stringify({ otaTransfer: null }),
        ]),
      });
      sendSuccess(res, { ok: true });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * Device-facing firmware download, mounted at /firmware.
 * Serves an uploaded .bin from the shared repo, LAN-authorized (source IP).
 * The `ota` command's `url` points here (e.g. /firmware/monophone_btn-1.1.0.bin).
 */
export const firmwareRouter = Router();
firmwareRouter.get('/:file', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const file = String(req.params.file);
    const from = normalizeIp(req.ip || req.socket.remoteAddress || undefined);
    console.log(
      `[OTA] firmware pull: ${file} from ${from}` +
      `${req.headers.range ? ` range=${req.headers.range}` : ' (full)'}`,
    );
    if (!FIRMWARE_FILE_RE.test(file)) throw new NotFoundError('Firmware', file);
    if (!isLanRequest(req)) {
      throw new ForbiddenError('Firmware download not permitted from this address');
    }
    await streamKey(req, res, `firmware/${file}`, 'application/octet-stream');
  } catch (err) {
    next(err);
  }
});

export default router;
