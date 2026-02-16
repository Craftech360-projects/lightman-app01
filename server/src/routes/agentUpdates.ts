/// <reference path="../types/express.d.ts" />
import { Router } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { pipeline } from 'stream/promises';
import { z } from 'zod';
import { env } from '../lib/env.js';
import { getDb } from '../lib/db.js';
import { sendSuccess, sendError, sendCreated } from '../lib/response.js';
import { authUser, requireRole } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';

const router = Router();

// Ensure upload directory exists
const uploadDir = path.join(env.STORAGE_PATH, 'agent-updates');

// Multer config: disk storage, 100MB max, .tar.gz only
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(uploadDir, { recursive: true });
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const timestamp = Date.now();
    // Sanitize filename: strip non-safe chars, remove .. sequences, strip leading dots
    let safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    safeName = safeName.replace(/\.\./g, '');
    safeName = safeName.replace(/^\.+/, '');
    if (safeName.length === 0) {
      cb(new Error('Invalid filename'), '');
      return;
    }
    cb(null, `${timestamp}-${safeName}`);
  },
});

const upload = multer({
  storage,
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
        // Clean up uploaded file
        try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
        sendError(res, 400, 'Version is required', 'MISSING_VERSION');
        return;
      }

      const platform = (req.body.platform as string) || 'linux';

      // Compute SHA256 checksum
      const hash = createHash('sha256');
      const stream = fs.createReadStream(req.file.path);
      await pipeline(stream, hash);
      const checksum = hash.digest('hex');

      // Insert into database
      const db = getDb();
      const [row] = await db('agent_versions')
        .insert({
          filename: req.file.filename,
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

/**
 * GET /api/agent/download/:id
 * Download an agent update tarball by version ID.
 */
router.get(
  '/download/:id',
  authUser,
  async (req, res, next) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const db = getDb();

      const row = await db('agent_versions').where({ id }).first();
      if (!row) {
        sendError(res, 404, 'Version not found', 'NOT_FOUND');
        return;
      }

      const filePath = path.join(uploadDir, row.filename);
      if (!fs.existsSync(filePath)) {
        sendError(res, 404, 'File not found on disk', 'FILE_MISSING');
        return;
      }

      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${row.filename}"`);
      res.setHeader('Content-Length', row.file_size);

      const stream = fs.createReadStream(filePath);
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
