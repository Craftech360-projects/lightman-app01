import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { env } from '../lib/env.js';
import { NotFoundError } from '../lib/errors.js';

/**
 * Get the full storage path for a file
 */
export function getStoragePath(
  siteId: string,
  contentType: string,
  contentId: string,
  version: number,
  filename: string
): string {
  return path.join(
    env.STORAGE_PATH,
    siteId,
    contentType,
    contentId,
    `v${version}`,
    filename
  );
}

/**
 * Ensure a directory exists, creating it recursively if needed
 */
export function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Store a file to disk and return metadata
 */
export async function storeFile(params: {
  siteId: string;
  contentType: string;
  contentId: string;
  version: number;
  filename: string;
  buffer: Buffer;
}): Promise<{ filePath: string; fileSize: number; hash: string }> {
  const { siteId, contentType, contentId, version, filename, buffer } = params;

  // Get full path and create directory structure
  const fullPath = getStoragePath(siteId, contentType, contentId, version, filename);
  const dirPath = path.dirname(fullPath);
  ensureDir(dirPath);

  // Write file to disk
  await fs.promises.writeFile(fullPath, buffer);

  // Compute hash
  const hash = computeHash(buffer);

  // Get relative path (from STORAGE_PATH)
  const relativePath = path.relative(env.STORAGE_PATH, fullPath);

  return {
    filePath: relativePath,
    fileSize: buffer.length,
    hash,
  };
}

/**
 * Delete a file from disk
 */
export async function deleteFile(relativePath: string): Promise<void> {
  const fullPath = path.join(env.STORAGE_PATH, relativePath);

  if (fs.existsSync(fullPath)) {
    await fs.promises.unlink(fullPath);
  }
}

/**
 * Get a readable stream for serving a file
 */
export function getFileStream(relativePath: string): fs.ReadStream {
  const fullPath = path.join(env.STORAGE_PATH, relativePath);

  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('File', relativePath);
  }

  return fs.createReadStream(fullPath);
}

/**
 * Get file statistics
 */
export async function getFileStats(
  relativePath: string
): Promise<{ size: number; mtime: Date }> {
  const fullPath = path.join(env.STORAGE_PATH, relativePath);

  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('File', relativePath);
  }

  const stats = await fs.promises.stat(fullPath);

  return {
    size: stats.size,
    mtime: stats.mtime,
  };
}

/**
 * Get disk space information for the storage path
 */
export async function getDiskSpace(): Promise<{
  freeGB: number;
  totalGB: number;
  usedPercent: number;
}> {
  const { statfs } = await import('fs');

  return new Promise((resolve, reject) => {
    statfs(env.STORAGE_PATH, (err, stats) => {
      if (err) {
        reject(err);
        return;
      }

      const totalBytes = stats.blocks * stats.bsize;
      const freeBytes = stats.bfree * stats.bsize;
      const usedBytes = totalBytes - freeBytes;

      resolve({
        freeGB: freeBytes / (1024 ** 3),
        totalGB: totalBytes / (1024 ** 3),
        usedPercent: (usedBytes / totalBytes) * 100,
      });
    });
  });
}

/**
 * Compute SHA-256 hash of a buffer
 */
export function computeHash(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}
