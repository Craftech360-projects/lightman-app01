import type { Readable } from 'stream';
import sharp from 'sharp';
import GIFEncoder from 'gif-encoder-2';
import { getFileStream } from './storage.js';

// Shared canvas every source image is fit into before encoding — animated
// GIFs require every frame to share one width/height, unlike the slideshow
// (which renders each image at its native size via CSS object-fit).
export const GIF_CANVAS = { width: 1920, height: 1080 } as const;

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function decodeFrame(filePath: string): Promise<Buffer> {
  const original = await streamToBuffer(await getFileStream(filePath));
  return sharp(original)
    .resize(GIF_CANVAS.width, GIF_CANVAS.height, { fit: 'cover' })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

/**
 * Build an animated GIF from a sequence of already-uploaded source images.
 * Frames share `GIF_CANVAS` dimensions (center-cropped to fit) and a single
 * shared per-frame delay, matching the idle-slideshow's shared-duration model.
 */
export async function encodeGifFromImages(params: {
  filePaths: string[];
  delayMs: number;
  loop: boolean;
}): Promise<Buffer> {
  const { filePaths, delayMs, loop } = params;
  if (filePaths.length < 2) {
    throw new Error('encodeGifFromImages requires at least 2 image paths');
  }

  const frames = await Promise.all(filePaths.map(decodeFrame));

  const encoder = new GIFEncoder(GIF_CANVAS.width, GIF_CANVAS.height, 'neuquant', false);
  encoder.setDelay(delayMs);
  encoder.setRepeat(loop ? 0 : -1);
  encoder.start();
  for (const frame of frames) {
    encoder.addFrame(frame);
  }
  encoder.finish();

  return encoder.out.getData();
}
