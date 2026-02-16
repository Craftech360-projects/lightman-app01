/// <reference path="../types/express.d.ts" />
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { env } from '../lib/env.js';
import { getDb } from '../lib/db.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { authUser } from '../middleware/auth.js';

const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pre-auth middleware: reject requests without API key before multer processes body ---
function preAuthApiKey(req: Request, res: Response, next: NextFunction): void {
  const apiKey = req.headers['x-api-key'] as string | undefined;
  if (!apiKey) {
    sendError(res, 401, 'Missing x-api-key header', 'UNAUTHORIZED');
    return;
  }
  next();
}

// --- Multer config: memory storage, 10MB max, JPEG/PNG only ---
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'image/jpeg' || file.mimetype === 'image/png') {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG and PNG files are allowed'));
    }
  },
});

/**
 * POST /api/devices/:id/screenshot
 * Agent uploads a screenshot using x-api-key header auth.
 */
router.post(
  '/:id/screenshot',
  preAuthApiKey,
  upload.single('screenshot'),
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      const deviceId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;

      // Validate UUID format to prevent path traversal
      if (!UUID_REGEX.test(deviceId)) {
        sendError(res, 400, 'Invalid device ID format', 'INVALID_ID');
        return;
      }

      const apiKey = req.headers['x-api-key'] as string;

      // Look up device by API key stored in config->>'apiKey'
      const db = getDb();
      const device = await db('devices')
        .whereRaw("config->>'apiKey' = ?", [apiKey])
        .first();

      if (!device) {
        sendError(res, 401, 'Invalid API key', 'UNAUTHORIZED');
        return;
      }

      // Validate that the device ID in the URL matches
      if (device.id !== deviceId) {
        sendError(res, 403, 'API key does not match device', 'FORBIDDEN');
        return;
      }

      if (!req.file) {
        sendError(res, 400, 'No screenshot file provided', 'MISSING_FILE');
        return;
      }

      // Build storage path
      const screenshotDir = path.join(env.STORAGE_PATH, 'screenshots', deviceId);
      await fs.promises.mkdir(screenshotDir, { recursive: true });

      const timestamp = Date.now();
      const filename = `${timestamp}.jpg`;
      const filePath = path.join(screenshotDir, filename);

      // Write the file
      await fs.promises.writeFile(filePath, req.file.buffer);

      // Keep only the last 10 screenshots — delete oldest
      const files = (await fs.promises.readdir(screenshotDir))
        .filter((f) => f.endsWith('.jpg') || f.endsWith('.png'))
        .sort(); // lexicographic sort = chronological for timestamp names

      if (files.length > 10) {
        const toDelete = files.slice(0, files.length - 10);
        for (const old of toDelete) {
          try {
            await fs.promises.unlink(path.join(screenshotDir, old));
          } catch {
            // Ignore delete errors
          }
        }
      }

      sendSuccess(res, {
        filename,
        size: req.file.size,
        timestamp,
      });
    } catch (err: any) {
      if (err.message === 'Only JPEG and PNG files are allowed') {
        sendError(res, 400, err.message, 'INVALID_FILE_TYPE');
        return;
      }
      sendError(res, 500, 'Failed to upload screenshot', 'INTERNAL_ERROR');
    }
  }
);

/**
 * GET /api/devices/:id/screenshots
 * List screenshots for a device (JWT auth).
 */
router.get(
  '/:id/screenshots',
  authUser,
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      const deviceId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;

      // Validate UUID format to prevent path traversal
      if (!UUID_REGEX.test(deviceId)) {
        sendError(res, 400, 'Invalid device ID format', 'INVALID_ID');
        return;
      }

      const screenshotDir = path.join(
        env.STORAGE_PATH,
        'screenshots',
        deviceId
      );

      // If directory doesn't exist, return empty array
      try {
        await fs.promises.access(screenshotDir);
      } catch {
        sendSuccess(res, []);
        return;
      }

      const fileNames = (await fs.promises.readdir(screenshotDir))
        .filter((f) => f.endsWith('.jpg') || f.endsWith('.png'))
        .sort()
        .reverse(); // newest first

      const result = await Promise.all(
        fileNames.map(async (filename) => {
          const fp = path.join(screenshotDir, filename);
          const stat = await fs.promises.stat(fp);
          // Extract timestamp from filename (e.g. "1700000000000.jpg")
          const tsMatch = filename.match(/^(\d+)\./);
          const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : stat.mtimeMs;

          return {
            filename,
            size: stat.size,
            timestamp,
            url: `/storage/screenshots/${deviceId}/${filename}`,
          };
        })
      );

      sendSuccess(res, result);
    } catch {
      sendError(res, 500, 'Failed to list screenshots', 'INTERNAL_ERROR');
    }
  }
);

export default router;
