import { Readable } from 'stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { getTestApp } from '../helpers/testApp.js';
import { getStorage } from '../../services/storageBackend.js';
import { TEST_CONTENT_ID, TEST_SITE_ID } from '../helpers/auth.js';

const SPECIAL_FILENAME = 'My Clip #1 (final)+é.mov';
const ENCODED_SPECIAL_FILENAME = 'My%20Clip%20%231%20(final)%2B%C3%A9.mov';

describe('Routes: /storage', () => {
  let app: ReturnType<typeof getTestApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    app = getTestApp();
  });

  it('serves percent-encoded filenames and returns video/quicktime for MOV files', async () => {
    const storage = {
      storeFile: vi.fn(),
      getFileStream: vi.fn().mockResolvedValue(Readable.from(Buffer.from('movie'))),
      getFileStreamRange: vi.fn(),
      deleteFile: vi.fn(),
      getFileStats: vi.fn().mockResolvedValue({
        size: 5,
        mtime: new Date('2026-04-28T00:00:00.000Z'),
      }),
      fileExists: vi.fn().mockResolvedValue(true),
      listFiles: vi.fn(),
      getDiskSpace: vi.fn(),
    };
    vi.mocked(getStorage).mockReturnValue(storage as any);

    const res = await request(app).get(
      `/storage/${TEST_SITE_ID}/video/${TEST_CONTENT_ID}/v1/${ENCODED_SPECIAL_FILENAME}`
    );

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('video/quicktime');
    expect(storage.fileExists).toHaveBeenCalledWith(
      `${TEST_SITE_ID}/video/${TEST_CONTENT_ID}/v1/${SPECIAL_FILENAME}`
    );
  });

  it('rejects traversal-like filenames', async () => {
    const res = await request(app).get(
      `/storage/${TEST_SITE_ID}/video/${TEST_CONTENT_ID}/v1/..%5Csecret.mov`
    );

    expect(res.status).toBe(400);
    expect(vi.mocked(getStorage)).not.toHaveBeenCalled();
  });

  describe('TIFF preview', () => {
    async function makeTiffBuffer(): Promise<Buffer> {
      return sharp({
        create: { width: 8, height: 4, channels: 3, background: { r: 255, g: 0, b: 0 } },
      })
        .tiff()
        .toBuffer();
    }

    it('generates and caches a JPEG preview for a TIFF file', async () => {
      const tiff = await makeTiffBuffer();
      const storage = {
        storeFile: vi.fn().mockResolvedValue(undefined),
        getFileStream: vi.fn().mockResolvedValue(Readable.from(tiff)),
        getFileStreamRange: vi.fn(),
        deleteFile: vi.fn(),
        getFileStats: vi.fn(),
        // true for the original file, false for the (not yet created) cached preview
        fileExists: vi.fn().mockImplementation((k: string) => Promise.resolve(!k.startsWith('previews/'))),
        listFiles: vi.fn(),
        getDiskSpace: vi.fn(),
      };
      vi.mocked(getStorage).mockReturnValue(storage as any);

      const res = await request(app).get(
        `/storage/${TEST_SITE_ID}/image/${TEST_CONTENT_ID}/v1/scan.tif/preview?w=200`
      );

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('image/jpeg');
      expect(res.headers['cache-control']).toContain('immutable');
      // JPEG SOI marker
      expect(res.body[0]).toBe(0xff);
      expect(res.body[1]).toBe(0xd8);
      // The generated preview was written back to the cache
      expect(storage.storeFile).toHaveBeenCalledTimes(1);
      expect(storage.storeFile.mock.calls[0][0]).toContain('previews/');
    });

    it('reports page count without a full decode', async () => {
      const tiff = await makeTiffBuffer();
      const storage = {
        storeFile: vi.fn().mockResolvedValue(undefined),
        getFileStream: vi.fn().mockResolvedValue(Readable.from(tiff)),
        getFileStreamRange: vi.fn(),
        deleteFile: vi.fn(),
        getFileStats: vi.fn(),
        fileExists: vi.fn().mockImplementation((k: string) => Promise.resolve(!k.startsWith('previews/'))),
        listFiles: vi.fn(),
        getDiskSpace: vi.fn(),
      };
      vi.mocked(getStorage).mockReturnValue(storage as any);

      const res = await request(app).get(
        `/storage/${TEST_SITE_ID}/image/${TEST_CONTENT_ID}/v1/scan.tif/preview-info`
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ pages: 1, width: 8, height: 4 });
    });

    it('rejects preview requests for non-TIFF files', async () => {
      const res = await request(app).get(
        `/storage/${TEST_SITE_ID}/image/${TEST_CONTENT_ID}/v1/photo.jpg/preview`
      );

      expect(res.status).toBe(400);
      expect(vi.mocked(getStorage)).not.toHaveBeenCalled();
    });

    it('404s when the original file does not exist', async () => {
      const storage = {
        storeFile: vi.fn(),
        getFileStream: vi.fn(),
        getFileStreamRange: vi.fn(),
        deleteFile: vi.fn(),
        getFileStats: vi.fn(),
        fileExists: vi.fn().mockResolvedValue(false),
        listFiles: vi.fn(),
        getDiskSpace: vi.fn(),
      };
      vi.mocked(getStorage).mockReturnValue(storage as any);

      const res = await request(app).get(
        `/storage/${TEST_SITE_ID}/image/${TEST_CONTENT_ID}/v1/missing.tif/preview`
      );

      expect(res.status).toBe(404);
    });
  });
});
