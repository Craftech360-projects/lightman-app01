import { describe, it, expect, vi, beforeEach } from 'vitest';
import sharp from 'sharp';
import { Readable } from 'stream';
import { encodeGifFromImages, GIF_CANVAS } from '../../services/gifGenerator.js';
import { getFileStream } from '../../services/storage.js';

vi.mock('../../services/storage.js', () => ({
  getFileStream: vi.fn(),
}));

async function fixturePngBuffer(color: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({
    create: {
      width: 40,
      height: 30,
      channels: 3,
      background: color,
    },
  }).png().toBuffer();
}

function bufferToStream(buf: Buffer): Readable {
  return Readable.from(buf);
}

describe('services/gifGenerator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws when fewer than 2 image paths are given', async () => {
    await expect(
      encodeGifFromImages({ filePaths: ['only-one.png'], delayMs: 800, loop: true })
    ).rejects.toThrow(/at least 2/i);
  });

  it('encodes a multi-frame animated GIF from source images', async () => {
    const red = await fixturePngBuffer({ r: 255, g: 0, b: 0 });
    const blue = await fixturePngBuffer({ r: 0, g: 0, b: 255 });
    const green = await fixturePngBuffer({ r: 0, g: 255, b: 0 });

    vi.mocked(getFileStream)
      .mockResolvedValueOnce(bufferToStream(red))
      .mockResolvedValueOnce(bufferToStream(blue))
      .mockResolvedValueOnce(bufferToStream(green));

    const gifBuffer = await encodeGifFromImages({
      filePaths: ['a.png', 'b.png', 'c.png'],
      delayMs: 500,
      loop: true,
    });

    expect(Buffer.isBuffer(gifBuffer)).toBe(true);
    expect(gifBuffer.length).toBeGreaterThan(0);

    const meta = await sharp(gifBuffer, { animated: true }).metadata();
    expect(meta.pages).toBe(3);
    expect(meta.width).toBe(GIF_CANVAS.width);
    // sharp reports `height` as the stacked canvas height (pageHeight * pages)
    // for multi-page/animated images; `pageHeight` is the per-frame height.
    expect(meta.pageHeight).toBe(GIF_CANVAS.height);
  });
});
