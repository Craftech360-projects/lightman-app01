import { Readable } from 'stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { getTestApp } from '../helpers/testApp.js';
import { getDb } from '../../lib/db.js';
import { getStorage } from '../../services/storageBackend.js';
import { publishAudioCommand } from '../../services/mqttClient.js';
import { createMockKnex, type MockKnex } from '../helpers/mockDb.js';
import {
  authHeader,
  SUPER_ADMIN,
  SITE_ADMIN,
  OPERATOR,
  TEST_SITE_ID,
  TEST_DEVICE_ID,
} from '../helpers/auth.js';

function seedDevice(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_DEVICE_ID,
    site_id: TEST_SITE_ID,
    type: 'esp32_audio',
    status: 'online',
    ip_address: '127.0.0.1',
    last_seen: null,
    config: {
      audioInventory: [{ path: '/audio/a.mp3', size: 10 }],
      lastStatus: { fw: '1.0.0', sd_free_bytes: 1000, online: true },
    },
    ...overrides,
  };
}

describe('Routes: /api/audio', () => {
  let app: ReturnType<typeof getTestApp>;
  let mockDb: MockKnex;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb = createMockKnex();
    vi.mocked(getDb).mockReturnValue(mockDb as never);
    app = getTestApp();
  });

  it('rejects the files endpoint without auth', async () => {
    mockDb._setTableData('devices', [seedDevice()]);
    const res = await request(app).get(`/api/audio/devices/${TEST_DEVICE_ID}/files`);
    expect(res.status).toBe(401);
  });

  it('returns the cached SD inventory for the files endpoint', async () => {
    mockDb._setTableData('devices', [seedDevice()]);
    const res = await request(app)
      .get(`/api/audio/devices/${TEST_DEVICE_ID}/files`)
      .set('Authorization', authHeader(SUPER_ADMIN));
    expect(res.status).toBe(200);
    expect(res.body.data.files).toHaveLength(1);
    expect(res.body.data.mqttConnected).toBe(false);
  });

  it('forbids access when the user has no access to the device site', async () => {
    mockDb._setTableData('devices', [
      seedDevice({ site_id: 'b0000000-0000-0000-0000-0000000000ff' }),
    ]);
    const res = await request(app)
      .get(`/api/audio/devices/${TEST_DEVICE_ID}/files`)
      .set('Authorization', authHeader(SITE_ADMIN));
    expect(res.status).toBe(403);
  });

  it('rejects a device that is not an esp32_audio device', async () => {
    mockDb._setTableData('devices', [seedDevice({ type: 'kiosk' })]);
    const res = await request(app)
      .get(`/api/audio/devices/${TEST_DEVICE_ID}/files`)
      .set('Authorization', authHeader(SUPER_ADMIN));
    expect(res.status).toBe(400);
  });

  it('stores the transfer and dispatches update_file over MQTT on upload', async () => {
    mockDb._setTableData('devices', [seedDevice()]);
    vi.mocked(publishAudioCommand).mockReturnValue('cmd-1');
    const res = await request(app)
      .post(`/api/audio/devices/${TEST_DEVICE_ID}/upload`)
      .set('Authorization', authHeader(OPERATOR))
      .field('path', '/audio/a.mp3')
      .attach('file', Buffer.from('id3-audio-bytes'), {
        filename: 'a.mp3',
        contentType: 'audio/mpeg',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.path).toBe('/audio/a.mp3');
    expect(publishAudioCommand).toHaveBeenCalledWith(
      '127.0.0.1',
      expect.objectContaining({ action: 'update_file', path: '/audio/a.mp3' }),
    );
  });

  it('returns 503 on upload when the MQTT broker is down', async () => {
    mockDb._setTableData('devices', [seedDevice()]);
    vi.mocked(publishAudioCommand).mockReturnValue(null);
    const res = await request(app)
      .post(`/api/audio/devices/${TEST_DEVICE_ID}/upload`)
      .set('Authorization', authHeader(OPERATOR))
      .field('path', '/audio/a.mp3')
      .attach('file', Buffer.from('id3-audio-bytes'), {
        filename: 'a.mp3',
        contentType: 'audio/mpeg',
      });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('MQTT_DOWN');
  });

  it('returns 404 for a blob download of an unknown device', async () => {
    mockDb._setTableData('devices', []);
    const res = await request(app).get(`/api/audio/blob/${TEST_DEVICE_ID}`);
    expect(res.status).toBe(404);
  });

  it('allows a blob download from a private/LAN source even when the IP does not exactly match (Docker NAT)', async () => {
    // Behind Docker Desktop the ESP appears as the bridge gateway, not its real
    // IP — a private source must still be authorized.
    mockDb._setTableData('devices', [
      seedDevice({
        ip_address: '10.0.0.99',
        config: { currentTransfer: { storageKey: 'audio/x/y/a.mp3', filename: 'a.mp3' } },
      }),
    ]);
    const storage = {
      storeFile: vi.fn(),
      getFileStream: vi.fn().mockResolvedValue(Readable.from(Buffer.from('audio-bytes'))),
      getFileStreamRange: vi.fn(),
      deleteFile: vi.fn(),
      getFileStats: vi.fn().mockResolvedValue({ size: 11, mtime: new Date('2026-04-11T00:00:00.000Z') }),
      fileExists: vi.fn().mockResolvedValue(true),
      listFiles: vi.fn(),
      getDiskSpace: vi.fn(),
    };
    vi.mocked(getStorage).mockReturnValue(storage as never);
    const res = await request(app).get(`/api/audio/blob/${TEST_DEVICE_ID}`);
    expect(res.status).toBe(200);
  });

  it('streams the pending transfer to the device IP', async () => {
    mockDb._setTableData('devices', [
      seedDevice({
        ip_address: '127.0.0.1',
        config: { currentTransfer: { storageKey: 'audio/x/y/a.mp3', filename: 'a.mp3' } },
      }),
    ]);
    const storage = {
      storeFile: vi.fn(),
      getFileStream: vi.fn().mockResolvedValue(Readable.from(Buffer.from('audio-bytes'))),
      getFileStreamRange: vi.fn(),
      deleteFile: vi.fn(),
      getFileStats: vi.fn().mockResolvedValue({ size: 11, mtime: new Date('2026-04-11T00:00:00.000Z') }),
      fileExists: vi.fn().mockResolvedValue(true),
      listFiles: vi.fn(),
      getDiskSpace: vi.fn(),
    };
    vi.mocked(getStorage).mockReturnValue(storage as never);

    const res = await request(app).get(`/api/audio/blob/${TEST_DEVICE_ID}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('audio/mpeg');
  });

  it('accepts an OTA upload and dispatches an ota command with the variant', async () => {
    mockDb._setTableData('devices', [seedDevice()]);
    vi.mocked(publishAudioCommand).mockReturnValue('ota-1');
    const res = await request(app)
      .post(`/api/audio/devices/${TEST_DEVICE_ID}/ota`)
      .set('Authorization', authHeader(OPERATOR))
      .attach('file', Buffer.from('firmware-bytes'), {
        filename: 'monophone_btn-1.1.0.bin',
        contentType: 'application/octet-stream',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.variant).toBe('monophone_btn');
    expect(publishAudioCommand).toHaveBeenCalledWith(
      '127.0.0.1',
      expect.objectContaining({
        action: 'ota',
        variant: 'monophone_btn',
        url: '/firmware/monophone_btn-1.1.0.bin',
      }),
    );
  });

  it('rejects an OTA .bin whose name has no known variant prefix', async () => {
    mockDb._setTableData('devices', [seedDevice()]);
    const res = await request(app)
      .post(`/api/audio/devices/${TEST_DEVICE_ID}/ota`)
      .set('Authorization', authHeader(OPERATOR))
      .attach('file', Buffer.from('firmware-bytes'), {
        filename: 'randomfirmware.bin',
        contentType: 'application/octet-stream',
      });
    expect(res.status).toBe(400);
  });

  it('serves a firmware .bin from /firmware to a LAN source', async () => {
    const storage = {
      storeFile: vi.fn(),
      getFileStream: vi.fn().mockResolvedValue(Readable.from(Buffer.from('firmware-bytes'))),
      getFileStreamRange: vi.fn(),
      deleteFile: vi.fn(),
      getFileStats: vi.fn().mockResolvedValue({ size: 14, mtime: new Date('2026-04-11T00:00:00.000Z') }),
      fileExists: vi.fn().mockResolvedValue(true),
      listFiles: vi.fn(),
      getDiskSpace: vi.fn(),
    };
    vi.mocked(getStorage).mockReturnValue(storage as never);
    const res = await request(app).get('/firmware/monophone_btn-1.1.0.bin');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/octet-stream');
    expect(storage.fileExists).toHaveBeenCalledWith('firmware/monophone_btn-1.1.0.bin');
  });

  it('rejects a firmware path that is not a .bin', async () => {
    const res = await request(app).get('/firmware/..%2Fsecret');
    expect(res.status).toBe(404);
  });
});
