import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'events';

/**
 * A stand-in for a browser's socket. `ws` sockets are EventEmitters with
 * send/close/ping — enough surface for the connection handler, and nothing here
 * touches the wire.
 */
class FakeSocket extends EventEmitter {
  readyState = 1;
  sent: string[] = [];
  closed: { code: number; reason: string } | null = null;

  send(data: string): void {
    this.sent.push(data);
  }

  close(code: number, reason: string): void {
    this.closed = { code, reason };
    this.readyState = 3;
  }

  ping(): void {}
  terminate(): void {
    this.readyState = 3;
  }
}

/** The WebSocketServer the module constructs, captured so tests can emit into
 *  the same 'connection' handler the real thing would. */
let capturedWss: (EventEmitter & { close: () => void }) | null = null;

// The factory is hoisted above this file's imports, so `events` is pulled in
// here rather than referenced from the module scope.
vi.mock('ws', async () => {
  const { EventEmitter: Emitter } = await import('events');
  class MockWebSocketServer extends Emitter {
    constructor() {
      super();
      // `new WebSocketServer(...)` must stay a real construct call, so the
      // instance records itself rather than being returned from a vi.fn.
      capturedWss = this as unknown as EventEmitter & { close: () => void };
    }
    close(): void {}
    handleUpgrade(): void {}
  }
  return {
    WebSocketServer: MockWebSocketServer,
    WebSocket: { OPEN: 1, CLOSED: 3 },
  };
});

vi.mock('../../lib/db.js', () => ({ getDb: vi.fn() }));
vi.mock('../../middleware/auth.js', () => ({ verifyAdminToken: vi.fn() }));

import { getDb } from '../../lib/db.js';
import { verifyAdminToken } from '../../middleware/auth.js';
import { createMockKnex } from '../helpers/mockDb.js';
import {
  initAdminWs,
  closeAdminWs,
  getAdminCount,
  pushToDeviceSubscribers,
} from '../../services/adminWs.js';
import { UnauthorizedError } from '../../lib/errors.js';

const SITE_A = '11111111-1111-1111-1111-111111111111';
const SITE_B = '22222222-2222-2222-2222-222222222222';
const DEVICE_IN_A = 'aaaaaaaa-0000-0000-0000-000000000001';
const DEVICE_IN_B = 'bbbbbbbb-0000-0000-0000-000000000001';

/** Let the async connection handler and its DB lookups settle. */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('adminWs', () => {
  let mockKnex: ReturnType<typeof createMockKnex>;

  beforeEach(() => {
    mockKnex = createMockKnex();
    vi.mocked(getDb).mockReturnValue(mockKnex as never);
    initAdminWs(new EventEmitter() as never);
  });

  afterEach(() => {
    closeAdminWs();
    capturedWss = null;
    vi.clearAllMocks();
  });

  async function connect(url = '/ws/admin?token=x'): Promise<FakeSocket> {
    const socket = new FakeSocket();
    capturedWss!.emit('connection', socket, { url, headers: { host: 'localhost' } });
    await settle();
    return socket;
  }

  function asUser(role: string, siteIds: string[] | null) {
    vi.mocked(verifyAdminToken).mockResolvedValue({
      id: 'u1',
      email: `${role}@hilight.local`,
      name: role,
      role,
      site_ids: siteIds,
    });
  }

  it('rejects a socket with no token', async () => {
    const socket = await connect('/ws/admin');
    expect(socket.closed?.code).toBe(4001);
    expect(getAdminCount()).toBe(0);
  });

  it('closes a revoked token instead of streaming to it', async () => {
    vi.mocked(verifyAdminToken).mockRejectedValue(new UnauthorizedError('Token has been revoked'));

    const socket = await connect();

    // This socket previously verified the signature only, so logging a user out
    // left their live connection receiving events for the rest of the day.
    expect(socket.closed?.code).toBe(4001);
    expect(socket.closed?.reason).toMatch(/revoked/i);
    expect(getAdminCount()).toBe(0);
  });

  it('refuses a device subscription outside the user’s sites', async () => {
    asUser('site_admin', [SITE_A]);
    mockKnex._setTableData('devices', [{ id: DEVICE_IN_B, site_id: SITE_B }]);

    const socket = await connect();
    expect(getAdminCount()).toBe(1);

    socket.emit(
      'message',
      Buffer.from(JSON.stringify({ type: 'subscribe:device', payload: { deviceId: DEVICE_IN_B } }))
    );
    await settle();

    socket.sent = [];
    pushToDeviceSubscribers(DEVICE_IN_B, { type: 'device:status', timestamp: Date.now() });
    // Any authenticated user used to be able to subscribe to any device ID and
    // receive another site's telemetry.
    expect(socket.sent).toHaveLength(0);
  });

  it('allows a subscription to a device in the user’s own site', async () => {
    asUser('site_admin', [SITE_A]);
    mockKnex._setTableData('devices', [{ id: DEVICE_IN_A, site_id: SITE_A }]);

    const socket = await connect();
    socket.emit(
      'message',
      Buffer.from(JSON.stringify({ type: 'subscribe:device', payload: { deviceId: DEVICE_IN_A } }))
    );
    await settle();

    socket.sent = [];
    pushToDeviceSubscribers(DEVICE_IN_A, { type: 'device:status', timestamp: Date.now() });
    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0]).type).toBe('device:status');
  });

  it('lets a super admin subscribe without a site lookup', async () => {
    asUser('super_admin', null);

    const socket = await connect();
    socket.emit(
      'message',
      Buffer.from(JSON.stringify({ type: 'subscribe:device', payload: { deviceId: DEVICE_IN_B } }))
    );
    await settle();

    socket.sent = [];
    pushToDeviceSubscribers(DEVICE_IN_B, { type: 'device:status', timestamp: Date.now() });
    expect(socket.sent).toHaveLength(1);
  });

  it('drops a subscription on unsubscribe', async () => {
    asUser('super_admin', null);
    const socket = await connect();

    socket.emit(
      'message',
      Buffer.from(JSON.stringify({ type: 'subscribe:device', payload: { deviceId: DEVICE_IN_A } }))
    );
    await settle();
    socket.emit(
      'message',
      Buffer.from(JSON.stringify({ type: 'unsubscribe:device', payload: { deviceId: DEVICE_IN_A } }))
    );
    await settle();

    socket.sent = [];
    pushToDeviceSubscribers(DEVICE_IN_A, { type: 'device:status', timestamp: Date.now() });
    expect(socket.sent).toHaveLength(0);
  });
});
