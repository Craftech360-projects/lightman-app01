// NOTE: This endpoint is intentionally unauthenticated.
// Display devices fetch content files without JWT authentication.
// See docs/security.md for security posture documentation.

import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { env } from '../lib/env.js';
import { NotFoundError } from '../lib/errors.js';
import { getFileStats } from '../services/storage.js';

const router = Router();

/**
 * GET /storage/:siteId/:contentType/:contentId/v:version/:filename
 * Serve a stored file with Range and ETag support
 */
router.get(
  '/:siteId/:contentType/:contentId/v:version/:filename',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { siteId, contentType, contentId, version, filename } = req.params;

      // Ensure all params are strings
      if (
        typeof siteId !== 'string' ||
        typeof contentType !== 'string' ||
        typeof contentId !== 'string' ||
        typeof version !== 'string' ||
        typeof filename !== 'string'
      ) {
        throw new NotFoundError('File');
      }

      // Construct relative path
      const relativePath = path.join(
        siteId,
        contentType,
        contentId,
        `v${version}`,
        filename
      );
      const storageRoot = path.resolve(env.STORAGE_PATH);
      const fullPath = path.resolve(storageRoot, relativePath);

      // Path traversal containment check
      if (!fullPath.startsWith(storageRoot + path.sep) && fullPath !== storageRoot) {
        res.status(400).json({ error: 'Invalid path' });
        return;
      }

      // Check if file exists
      if (!fs.existsSync(fullPath)) {
        throw new NotFoundError('File', relativePath);
      }

      // Get file stats
      const stats = await getFileStats(relativePath);
      const fileSize = stats.size;
      const mtime = stats.mtime;

      // Generate ETag (based on mtime and size)
      const etag = `"${mtime.getTime()}-${fileSize}"`;

      // Check If-None-Match for ETag caching
      if (req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      // Determine Content-Type from file extension
      const ext = path.extname(filename).toLowerCase();
      const contentTypeHeader = getContentType(ext);

      // Set common headers
      res.setHeader('Content-Type', contentTypeHeader);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('ETag', etag);

      // Handle Range requests
      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunkSize = end - start + 1;

        // Validate range
        if (start >= fileSize || end >= fileSize) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }

        // Set 206 Partial Content headers
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', chunkSize);

        // Stream the requested range
        const stream = fs.createReadStream(fullPath, { start, end });
        stream.pipe(res);
      } else {
        // Serve full file
        res.setHeader('Content-Length', fileSize);
        const stream = fs.createReadStream(fullPath);
        stream.pipe(res);
      }
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Get Content-Type header from file extension
 */
function getContentType(ext: string): string {
  const types: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
  };

  return types[ext] || 'application/octet-stream';
}

export default router;
