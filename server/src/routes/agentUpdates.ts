/// <reference path="../types/express.d.ts" />
import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { createHash } from 'crypto';
import { z } from 'zod';
import { sendSuccess, sendError, sendCreated } from '../lib/response.js';
import { authUser, requireRole, authDevice } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { getDb } from '../lib/db.js';
import { getStorage } from '../services/storageBackend.js';
import semver from 'semver';

const router = Router();

const UPDATES_PREFIX = 'agent-updates';

// Multer config: memory storage, 100MB max, .tar.gz only
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/gzip',
      'application/x-gzip',
      'application/x-tar',
      'application/x-compressed-tar',
      'application/octet-stream',
    ];
    if (allowed.includes(file.mimetype) || file.originalname.endsWith('.tar.gz') || file.originalname.endsWith('.tgz')) {
      cb(null, true);
    } else {
      cb(new Error('Only .tar.gz files are allowed'));
    }
  },
});

/**
 * POST /api/agent/upload
 * Upload a new agent update tarball (super_admin only).
 * Multipart form: file (tarball), version (string), platform (string, optional).
 */
router.post(
  '/upload',
  authUser,
  requireRole(['super_admin']),
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        sendError(res, 400, 'No file provided', 'MISSING_FILE');
        return;
      }

      const version = req.body.version as string | undefined;
      if (!version || version.trim().length === 0) {
        sendError(res, 400, 'Version is required', 'MISSING_VERSION');
        return;
      }

      const platform = (req.body.platform as string) || 'linux';

      // Compute SHA256 checksum from buffer
      const checksum = createHash('sha256').update(req.file.buffer).digest('hex');

      // Generate safe filename
      const timestamp = Date.now();
      let safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      safeName = safeName.replace(/\.\./g, '').replace(/^\.+/, '');
      if (safeName.length === 0) safeName = 'agent-update.tar.gz';
      const storedFilename = `${timestamp}-${safeName}`;

      // Store in storage backend
      const key = path.posix.join(UPDATES_PREFIX, storedFilename);
      await getStorage().storeFile(key, req.file.buffer);

      // Insert into database
      const db = getDb();
      const [row] = await db('agent_versions')
        .insert({
          filename: storedFilename,
          version: version.trim(),
          platform,
          checksum,
          file_size: req.file.size,
          uploaded_by: req.user?.id,
        })
        .returning('*');

      sendCreated(res, {
        ...row,
        download_url: `/api/agent/download/${row.id}`,
      });
    } catch (err) {
      next(err);
    }
  }
);

const listQuerySchema = z.object({
  platform: z.string().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

/**
 * GET /api/agent/versions
 * List all uploaded agent versions.
 */
router.get(
  '/versions',
  authUser,
  validateQuery(listQuerySchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const platform = req.query.platform as string | undefined;
      const limit = parseInt(req.query.limit as string, 10) || 50;

      let query = db('agent_versions')
        .select(
          'id', 'filename', 'version', 'platform', 'checksum',
          'file_size', 'uploaded_by', 'created_at'
        )
        .orderBy('created_at', 'desc')
        .limit(limit);

      if (platform) {
        query = query.where({ platform });
      }

      const rows = await query;

      const versions = rows.map((row: Record<string, unknown>) => ({
        ...row,
        download_url: `/api/agent/download/${row.id}`,
      }));

      sendSuccess(res, versions);
    } catch (err) {
      next(err);
    }
  }
);

const checkUpdateSchema = z.object({
  current_version: z.string().min(1),
  platform: z.string().optional(),
});

/**
 * GET /api/agent/check-update?current_version=1.0.0&platform=linux
 * Device-auth endpoint: agent polls this to check if a newer version exists.
 * Returns the latest version if newer than current_version, or null.
 */
router.get(
  '/check-update',
  authDevice,
  validateQuery(checkUpdateSchema),
  async (req, res, next) => {
    try {
      const currentVersion = req.query.current_version as string;
      const platform = (req.query.platform as string) || 'linux';
      const db = getDb();

      const latest = await db('agent_versions')
        .where({ platform })
        .orderBy('created_at', 'desc')
        .first();

      if (!latest) {
        sendSuccess(res, { update_available: false });
        return;
      }

      const isNewer = semver.valid(latest.version) && semver.valid(currentVersion)
        ? semver.gt(latest.version, currentVersion)
        : latest.version !== currentVersion;

      if (!isNewer) {
        sendSuccess(res, { update_available: false });
        return;
      }

      sendSuccess(res, {
        update_available: true,
        version: latest.version,
        checksum: latest.checksum,
        file_size: latest.file_size,
        download_url: `/api/agent/download/${latest.id}`,
        created_at: latest.created_at,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/agent/download/:id
 * Download an agent update tarball by version ID.
 * Accepts both JWT (admin) and API key (device/agent) auth.
 */
router.get(
  '/download/:id',
  // Accept either auth method
  (req, res, next) => {
    // Try JWT first, fall back to device API key
    authUser(req, res, (err) => {
      if (err) {
        authDevice(req, res, next);
      } else {
        next();
      }
    });
  },
  async (req, res, next) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const db = getDb();

      const row = await db('agent_versions').where({ id }).first();
      if (!row) {
        sendError(res, 404, 'Version not found', 'NOT_FOUND');
        return;
      }

      const storage = getStorage();
      const key = path.posix.join(UPDATES_PREFIX, row.filename);

      if (!(await storage.fileExists(key))) {
        sendError(res, 404, 'File not found on disk', 'FILE_MISSING');
        return;
      }

      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${row.filename}"`);
      res.setHeader('Content-Length', row.file_size);

      const stream = await storage.getFileStream(key);
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
