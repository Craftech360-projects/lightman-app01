import path from 'path';
import type { Readable } from 'stream';
import sharp from 'sharp';
import { getStorage } from './storageBackend.js';

// Browsers can't render TIFF in an <img>, and client-side JS decoding (UTIF) chokes
// on museum-scale scans (a 9920x7008 TIFF is ~278MB once decoded to RGBA) — every
// kiosk and every admin tab used to pay that decode cost independently, every time.
//
// Instead we decode once, here, with libvips (via sharp — tile-based, so it never
// materializes the whole raster in memory) and cache the resulting JPEG on the
// same StorageBackend as the original upload (FS or S3). Every subsequent request
// for that (file, width, page) is a plain cached-file read — no re-decode.

const MIN_WIDTH = 64;
const MAX_WIDTH = 2400;
const DEFAULT_WIDTH = 1600;

// Guards against a maliciously crafted TIFF header claiming an enormous canvas
// while being tiny on disk. 300MP comfortably covers real museum scans (the
// largest known in this system is ~70MP) with headroom.
const MAX_INPUT_PIXELS = 300_000_000;

export interface PreviewInfo {
  pages: number;
  width: number;
  height: number;
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function clampWidth(w: number | undefined): number {
  if (!w || Number.isNaN(w) || !Number.isFinite(w)) return DEFAULT_WIDTH;
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(w)));
}

function previewImageKey(originalKey: string, width: number, page: number): string {
  const dir = path.posix.dirname(originalKey);
  const base = path.posix.basename(originalKey);
  const suffix = page > 0 ? `p${page}-w${width}` : `w${width}`;
  return path.posix.join('previews', dir, `${base}.${suffix}.jpg`);
}

function previewInfoKey(originalKey: string): string {
  const dir = path.posix.dirname(originalKey);
  const base = path.posix.basename(originalKey);
  return path.posix.join('previews', dir, `${base}.info.json`);
}

// Dedupe concurrent requests for the same not-yet-cached output — several thumbnails
// can request the same preview at once (e.g. a media grid mounting) and should share
// a single decode instead of each triggering their own.
const inflightImage = new Map<string, Promise<Buffer>>();
const inflightInfo = new Map<string, Promise<PreviewInfo>>();

async function generatePreviewImage(
  originalKey: string,
  width: number,
  page: number
): Promise<Buffer> {
  const storage = getStorage();
  const original = await streamToBuffer(await storage.getFileStream(originalKey));
  const buffer = await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS, page })
    .rotate() // respect embedded EXIF/TIFF orientation
    .resize({ width, withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();

  const cacheKey = previewImageKey(originalKey, width, page);
  await storage.storeFile(cacheKey, buffer);
  return buffer;
}

/**
 * Get (or lazily generate + cache) a JPEG preview of one page of an image file.
 * `originalKey` is the storage key of the uploaded file (as used by getStorageKey).
 */
export async function getOrCreatePreviewImage(
  originalKey: string,
  opts: { width?: number; page?: number } = {}
): Promise<Buffer> {
  const width = clampWidth(opts.width);
  const page = Math.max(0, Math.floor(opts.page || 0));
  const storage = getStorage();
  const cacheKey = previewImageKey(originalKey, width, page);

  if (await storage.fileExists(cacheKey)) {
    return streamToBuffer(await storage.getFileStream(cacheKey));
  }

  const existing = inflightImage.get(cacheKey);
  if (existing) return existing;

  const job = generatePreviewImage(originalKey, width, page).finally(() => {
    inflightImage.delete(cacheKey);
  });
  inflightImage.set(cacheKey, job);
  return job;
}

async function generatePreviewInfo(originalKey: string): Promise<PreviewInfo> {
  const storage = getStorage();
  const original = await streamToBuffer(await storage.getFileStream(originalKey));
  const meta = await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  const info: PreviewInfo = {
    pages: meta.pages && meta.pages > 0 ? meta.pages : 1,
    width: meta.width || 0,
    height: meta.height || 0,
  };

  const cacheKey = previewInfoKey(originalKey);
  await storage.storeFile(cacheKey, Buffer.from(JSON.stringify(info)));
  return info;
}

/**
 * Get (or lazily generate + cache) page count / dimensions for a multi-page image
 * (e.g. a scanned multi-page TIFF document), without decoding pixel data.
 */
export async function getOrCreatePreviewInfo(originalKey: string): Promise<PreviewInfo> {
  const storage = getStorage();
  const cacheKey = previewInfoKey(originalKey);

  if (await storage.fileExists(cacheKey)) {
    const buf = await streamToBuffer(await storage.getFileStream(cacheKey));
    try {
      return JSON.parse(buf.toString('utf8')) as PreviewInfo;
    } catch {
      // fall through and regenerate a corrupted cache entry
    }
  }

  const existing = inflightInfo.get(cacheKey);
  if (existing) return existing;

  const job = generatePreviewInfo(originalKey).finally(() => {
    inflightInfo.delete(cacheKey);
  });
  inflightInfo.set(cacheKey, job);
  return job;
}
