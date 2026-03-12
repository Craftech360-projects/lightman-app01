import multer from 'multer';
import { ValidationError } from '../lib/errors.js';

/**
 * Map of supported MIME types to content types
 */
export const MIME_TYPE_MAP: Record<string, string> = {
  'video/mp4': 'video',
  'video/webm': 'video',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'image/gif': 'image',
  'image/svg+xml': 'image',
  'audio/mpeg': 'audio',
  'audio/mp3': 'audio',
  'audio/wav': 'audio',
  'audio/ogg': 'audio',
  'audio/webm': 'audio',
  'audio/aac': 'audio',
  'audio/mp4': 'audio',
  'audio/x-m4a': 'audio',
  'application/pdf': 'document',
  'application/zip': 'app',
};

/**
 * Get content type from MIME type
 */
export function getContentTypeFromMime(mimeType: string): string {
  const contentType = MIME_TYPE_MAP[mimeType];

  if (!contentType) {
    throw new ValidationError(`Unsupported MIME type: ${mimeType}`);
  }

  return contentType;
}

/**
 * Create a multer upload middleware with specified options
 */
export function createUploadMiddleware(options?: {
  maxSize?: number;
}): multer.Multer {
  const maxSize = options?.maxSize || 2 * 1024 * 1024 * 1024; // 2GB default

  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxSize,
    },
    fileFilter: (_req, file, callback) => {
      try {
        // Validate MIME type
        getContentTypeFromMime(file.mimetype);
        callback(null, true);
      } catch (err) {
        callback(err as Error);
      }
    },
  });
}
