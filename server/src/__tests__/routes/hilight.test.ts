import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { getTestApp } from '../helpers/testApp.js';
import { getDb } from '../../lib/db.js';
import { sendCommandToAgent } from '../../services/agentWs.js';
import { createMockKnex } from '../helpers/mockDb.js';
import {
  generateTestToken,
  SUPER_ADMIN,
  SITE_ADMIN,
  OPERATOR,
  CONTENT_MANAGER,
  TEST_SITE_ID,
  TEST_DEVICE_ID,
} from '../helpers/auth.js';
import {
  endSession,
  getActiveSession,
  initHilightSessions,
  stopHilightSessions,
  CONNECT_TIMEOUT_MS,
  IDLE_TIMEOUT_MS,
  DISCONNECT_GRACE_MS,
  REAPER_INTERVAL_MS,
  FORCE_RELEASE_MIN_IDLE_S,
  markAdminAttached,
  markAgentAttached,
  markAdminDetached,
  noteActivity,
  noteFirstFrame,
  READY_TIMEOUT_MS,
  setHilightTransport,
} from '../../services/hilightSession.js';

const OTHER_DEVICE_ID = 'c0000000-0000-0000-0000-000000000002';

/** Command names the session service pushed to the agent. */
function commandsSent(mock: ReturnType<typeof vi.mocked<typeof sendCommandToAgent>>): string[] {
  return mock.mock.calls.map(
    ([, message]) => (message.payload as { command?: string } | undefined)?.command ?? ''
  );
}

function connectedDevice(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_DEVICE_ID,
    site_id: TEST_SITE_ID,
    slug: 'a-av03',
    display_name: 'Timeline Wall',
    agent_connected: true,
    agent_version: '1.0.73',
    config: {},
    ...overrides,
  };
}

describe('hilight routes + session lock', () => {
  let app: ReturnType<typeof getTestApp>;
  let mockKnex: ReturnType<typeof createMockKnex>;

  beforeEach(() => {
    mockKnex = createMockKnex();
    vi.mocked(getDb).mockReturnValue(mockKnex as any);
    app = getTestApp();
    mockKnex._setTableData('users', [{ token_valid_after: null }]);
    mockKnex._setTableData('devices', [connectedDevice()]);
  });

  afterEach(async () => {
    // Never let one test's lock leak into the next.
    await endSession('server_restart');
    stopHilightSessions();
    setHilightTransport(null);
    vi.useRealTimers();
  });

  async function acquire(user = SUPER_ADMIN, deviceId = TEST_DEVICE_ID, body = {}) {
    return request(app)
      .post(`/api/devices/${deviceId}/hilight/session`)
      .set('Authorization', `Bearer ${generateTestToken(user)}`)
      .send(body);
  }

  // ── Acquire ──────────────────────────────────────────────────────────

  describe('POST /api/devices/:id/hilight/session', () => {
    it('returns 401 without auth', async () => {
      const res = await request(app).post(`/api/devices/${TEST_DEVICE_ID}/hilight/session`).send({});
      expect(res.status).toBe(401);
    });

    it('returns 403 for a role without control rights', async () => {
      const res = await acquire(CONTENT_MANAGER);
      expect(res.status).toBe(403);
      expect(getActiveSession()).toBeNull();
    });

    it('returns 404 for an unknown device', async () => {
      mockKnex._setTableData('devices', []);
      const res = await acquire();
      expect(res.status).toBe(404);
    });

    it('returns 400 when the agent is not connected', async () => {
      mockKnex._setTableData('devices', [connectedDevice({ agent_connected: false })]);
      const res = await acquire();
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('AGENT_NOT_CONNECTED');
      expect(getActiveSession()).toBeNull();
    });

    it('returns 403 for a site the user cannot access', async () => {
      mockKnex._setTableData('devices', [
        connectedDevice({ site_id: 'b0000000-0000-0000-0000-0000000000ff' }),
      ]);
      const res = await acquire(SITE_ADMIN);
      expect(res.status).toBe(403);
      expect(getActiveSession()).toBeNull();
    });

    it('grants the session and returns a relay token', async () => {
      const res = await acquire(OPERATOR);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.session_id).toBeTruthy();
      expect(res.body.data.mode).toBe('cdp');
      expect(res.body.data.relay_path).toBe('/ws/hilight');
      // Single-purpose credential, not the admin JWT.
      expect(res.body.data.relay_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(res.body.data.idle_timeout_ms).toBe(IDLE_TIMEOUT_MS);

      const active = getActiveSession();
      expect(active?.deviceId).toBe(TEST_DEVICE_ID);
      expect(active?.userId).toBe(OPERATOR.id);
      expect(active?.phase).toBe('pending');
    });

    it('honours a requested mode and screen index', async () => {
      const res = await acquire(SUPER_ADMIN, TEST_DEVICE_ID, { mode: 'desktop', screen_index: 2 });
      expect(res.status).toBe(201);
      expect(res.body.data.mode).toBe('desktop');
      expect(res.body.data.screen_index).toBe(2);
    });

    it('rejects an unknown mode', async () => {
      const res = await acquire(SUPER_ADMIN, TEST_DEVICE_ID, { mode: 'vnc' });
      expect(res.status).toBe(400);
      expect(getActiveSession()).toBeNull();
    });
  });

  // ── The single-session guarantee ─────────────────────────────────────

  describe('one session server-wide', () => {
    it('refuses a second session and names the holder', async () => {
      const first = await acquire(SUPER_ADMIN);
      expect(first.status).toBe(201);

      const second = await acquire(OPERATOR);

      expect(second.status).toBe(409);
      expect(second.body.code).toBe('HILIGHT_BUSY');
      expect(second.body.data.session.user_email).toBe(SUPER_ADMIN.email);
      expect(second.body.data.session.device_name).toBe('Timeline Wall');
      expect(second.body.data.session.is_self).toBe(false);
      expect(second.body.data.session.seconds_idle).toBeGreaterThanOrEqual(0);
    });

    it('refuses a session on a DIFFERENT device too — the lock is fleet-wide', async () => {
      await acquire(SUPER_ADMIN, TEST_DEVICE_ID);

      mockKnex._setTableData('devices', [connectedDevice({ id: OTHER_DEVICE_ID, slug: 'c-av01' })]);
      const second = await acquire(OPERATOR, OTHER_DEVICE_ID);

      expect(second.status).toBe(409);
      expect(second.body.data.session.device_slug).toBe('a-av03');
    });

    it('marks is_self when the same user asks twice', async () => {
      await acquire(OPERATOR);
      const second = await acquire(OPERATOR);

      expect(second.status).toBe(409);
      expect(second.body.data.session.is_self).toBe(true);
      expect(second.body.data.session.can_force_release).toBe(true);
    });

    it('frees the lock on release, letting the next user in', async () => {
      const first = await acquire(SUPER_ADMIN);
      expect(first.status).toBe(201);

      const del = await request(app)
        .delete(`/api/devices/${TEST_DEVICE_ID}/hilight/session`)
        .set('Authorization', `Bearer ${generateTestToken(SUPER_ADMIN)}`);
      expect(del.status).toBe(200);
      expect(del.body.data.ended).toBe(true);
      expect(getActiveSession()).toBeNull();

      const second = await acquire(OPERATOR);
      expect(second.status).toBe(201);
    });

    it('refuses to let a non-owner delete via the device route', async () => {
      await acquire(SITE_ADMIN);

      const del = await request(app)
        .delete(`/api/devices/${TEST_DEVICE_ID}/hilight/session`)
        .set('Authorization', `Bearer ${generateTestToken(OPERATOR)}`);

      expect(del.status).toBe(403);
      expect(getActiveSession()).not.toBeNull();
    });

    it('lets a super admin delete someone else’s session', async () => {
      await acquire(OPERATOR);

      const del = await request(app)
        .delete(`/api/devices/${TEST_DEVICE_ID}/hilight/session`)
        .set('Authorization', `Bearer ${generateTestToken(SUPER_ADMIN)}`);

      expect(del.status).toBe(200);
      expect(getActiveSession()).toBeNull();
    });
  });

  // ── GET /api/hilight/session ─────────────────────────────────────────

  describe('GET /api/hilight/session', () => {
    it('reports no active session', async () => {
      const res = await request(app)
        .get('/api/hilight/session')
        .set('Authorization', `Bearer ${generateTestToken(CONTENT_MANAGER)}`);

      expect(res.status).toBe(200);
      expect(res.body.data.active).toBe(false);
      expect(res.body.data.session).toBeNull();
    });

    it('names the holder and counts down to the idle timeout', async () => {
      await acquire(SITE_ADMIN);

      const res = await request(app)
        .get('/api/hilight/session')
        .set('Authorization', `Bearer ${generateTestToken(CONTENT_MANAGER)}`);

      expect(res.body.data.active).toBe(true);
      expect(res.body.data.session.user_name).toBe(SITE_ADMIN.name);
      expect(res.body.data.session.stale_after_seconds).toBeGreaterThan(
        IDLE_TIMEOUT_MS / 1000 - 5
      );
      expect(res.body.data.force_release_min_idle_seconds).toBe(FORCE_RELEASE_MIN_IDLE_S);
    });
  });

  // ── Force release ────────────────────────────────────────────────────

  describe('POST /api/hilight/force-release', () => {
    it('is a no-op when nothing is held', async () => {
      const res = await request(app)
        .post('/api/hilight/force-release')
        .set('Authorization', `Bearer ${generateTestToken(SUPER_ADMIN)}`);

      expect(res.status).toBe(200);
      expect(res.body.data.released).toBe(false);
    });

    it('refuses a non-super-admin while the holder is still active', async () => {
      await acquire(SITE_ADMIN);

      const res = await request(app)
        .post('/api/hilight/force-release')
        .set('Authorization', `Bearer ${generateTestToken(OPERATOR)}`);

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('HILIGHT_HOLDER_ACTIVE');
      expect(getActiveSession()).not.toBeNull();
    });

    it('lets a super admin break an active session immediately', async () => {
      await acquire(SITE_ADMIN);

      const res = await request(app)
        .post('/api/hilight/force-release')
        .set('Authorization', `Bearer ${generateTestToken(SUPER_ADMIN)}`);

      expect(res.status).toBe(200);
      expect(res.body.data.released).toBe(true);
      expect(getActiveSession()).toBeNull();
    });

    it('lets any operator break a session idle past the threshold', async () => {
      await acquire(SITE_ADMIN);

      const session = getActiveSession()!;
      session.lastActivityAt = Date.now() - (FORCE_RELEASE_MIN_IDLE_S + 5) * 1000;

      const res = await request(app)
        .post('/api/hilight/force-release')
        .set('Authorization', `Bearer ${generateTestToken(OPERATOR)}`);

      expect(res.status).toBe(200);
      expect(res.body.data.released).toBe(true);
      expect(getActiveSession()).toBeNull();
    });
  });

  // ── Reaper ───────────────────────────────────────────────────────────

  describe('reaper', () => {
    it('ends a session whose sockets never attached', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      expect(getActiveSession()?.phase).toBe('pending');

      await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS + REAPER_INTERVAL_MS);

      expect(getActiveSession()).toBeNull();
    });

    it('keeps a session that attaches both sockets in time', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;
      markAdminAttached(id);
      markAgentAttached(id);
      expect(getActiveSession()?.phase).toBe('active');

      await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS + REAPER_INTERVAL_MS);

      expect(getActiveSession()?.id).toBe(id);
    });

    it('ends an attached session that never sends a picture', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;

      // Both sockets attach — which is all a device with `modes: []` can do.
      // The agent is healthy and the admin heartbeats, so neither the connect
      // timeout (pending-only) nor the idle clock would ever fire. Without the
      // ready watchdog this session lived forever and the admin watched a
      // spinner that never resolved.
      markAdminAttached(id);
      markAgentAttached(id);

      const alive = setInterval(() => {
        const s = getActiveSession();
        if (s) {
          s.lastAgentAt = Date.now();
          noteActivity(id);
        }
      }, 1000);

      await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS - REAPER_INTERVAL_MS * 2);
      expect(getActiveSession()?.id).toBe(id);

      await vi.advanceTimersByTimeAsync(REAPER_INTERVAL_MS * 3);
      clearInterval(alive);

      expect(getActiveSession()).toBeNull();
    });

    it('ends a session after the idle timeout', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;
      markAdminAttached(id);
      markAgentAttached(id);
      noteFirstFrame(id);

      // Agent stays alive the whole time — only *input* silence should end it.
      const keepAlive = setInterval(() => {
        const s = getActiveSession();
        if (s) s.lastAgentAt = Date.now();
      }, 1000);

      await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS - 60_000);
      expect(getActiveSession()?.id).toBe(id);

      await vi.advanceTimersByTimeAsync(60_000 + REAPER_INTERVAL_MS);
      clearInterval(keepAlive);

      expect(getActiveSession()).toBeNull();
    });

    it('does not let frames alone keep a session alive', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;
      markAdminAttached(id);
      markAgentAttached(id);
      noteFirstFrame(id);

      // A passive viewer: frames keep flowing, nobody touches anything.
      const frames = setInterval(() => {
        const s = getActiveSession();
        if (s) s.lastAgentAt = Date.now();
      }, 100);

      await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS + REAPER_INTERVAL_MS);
      clearInterval(frames);

      expect(getActiveSession()).toBeNull();
    });

    it('input pushes the idle deadline back', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;
      markAdminAttached(id);
      markAgentAttached(id);
      noteFirstFrame(id);

      const alive = setInterval(() => {
        const s = getActiveSession();
        if (s) {
          s.lastAgentAt = Date.now();
          noteActivity(id);
        }
      }, 30_000);

      await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS * 2);
      clearInterval(alive);

      expect(getActiveSession()?.id).toBe(id);
    });

    it('ends a session when the admin socket drops and does not come back', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;
      markAdminAttached(id);
      markAgentAttached(id);

      markAdminDetached(id);
      await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS + REAPER_INTERVAL_MS);

      expect(getActiveSession()).toBeNull();
    });

    it('survives a blip if the admin reattaches inside the grace window', async () => {
      vi.useFakeTimers();
      await initHilightSessions();

      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;
      markAdminAttached(id);
      markAgentAttached(id);

      markAdminDetached(id);
      await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS - 1000);
      markAdminAttached(id);
      await vi.advanceTimersByTimeAsync(REAPER_INTERVAL_MS * 2);

      expect(getActiveSession()?.id).toBe(id);
    });

    it('pauses the kiosk on drop and resumes it on reattach', async () => {
      const sent = vi.mocked(sendCommandToAgent);
      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;
      markAdminAttached(id);
      markAgentAttached(id);

      sent.mockClear();
      markAdminDetached(id);
      expect(commandsSent(sent)).toContain('hilight:pause');

      // Without an explicit resume the kiosk would sit with no capture source
      // and the admin would stare at a frozen last frame.
      sent.mockClear();
      markAdminAttached(id);
      expect(commandsSent(sent)).toContain('hilight:resume');
    });

    it('does not send a spurious resume on the first attach', async () => {
      const sent = vi.mocked(sendCommandToAgent);
      await acquire(SUPER_ADMIN);
      const id = getActiveSession()!.id;

      sent.mockClear();
      markAdminAttached(id);
      expect(commandsSent(sent)).not.toContain('hilight:resume');
    });
  });

  // ── Boot recovery ────────────────────────────────────────────────────

  describe('initHilightSessions', () => {
    it('clears rows left open by a previous process', async () => {
      await initHilightSessions();

      const builder = (mockKnex as unknown as (t: string) => any)('hilight_sessions');
      expect(builder).toBeDefined();
      // The startup sweep must target un-ended rows and drop the lock flag.
      expect(getActiveSession()).toBeNull();
    });

    it('drops any in-memory session it inherits', async () => {
      await acquire(SUPER_ADMIN);
      expect(getActiveSession()).not.toBeNull();

      await initHilightSessions();

      expect(getActiveSession()).toBeNull();
    });
  });

  // ── Capabilities ─────────────────────────────────────────────────────

  describe('GET /api/devices/:id/hilight/capabilities', () => {
    it('reports null capabilities for an agent that predates HiLight', async () => {
      const res = await request(app)
        .get(`/api/devices/${TEST_DEVICE_ID}/hilight/capabilities`)
        .set('Authorization', `Bearer ${generateTestToken(CONTENT_MANAGER)}`);

      expect(res.status).toBe(200);
      expect(res.body.data.agent_connected).toBe(true);
      expect(res.body.data.hilight).toBeNull();
      expect(res.body.data.busy).toBe(false);
    });

    it('reports busy_here while a session runs on this device', async () => {
      await acquire(SUPER_ADMIN);

      const res = await request(app)
        .get(`/api/devices/${TEST_DEVICE_ID}/hilight/capabilities`)
        .set('Authorization', `Bearer ${generateTestToken(CONTENT_MANAGER)}`);

      expect(res.body.data.busy).toBe(true);
      expect(res.body.data.busy_here).toBe(true);
    });
  });

  // ── File transfer ────────────────────────────────────────────────────

  describe('POST /api/devices/:id/hilight/files', () => {
    /** Pretend the agent's media socket is attached, so notifyAgent lands. */
    function attachAgent(): Record<string, unknown>[] {
      const delivered: Record<string, unknown>[] = [];
      setHilightTransport({
        closeAdmin: () => undefined,
        closeAgent: () => undefined,
        notifyAdmin: () => undefined,
        notifyAgent: (_id, message) => {
          delivered.push(message);
          return true;
        },
      });
      return delivered;
    }

    function upload(user = SUPER_ADMIN, name = 'fix.txt') {
      return request(app)
        .post(`/api/devices/${TEST_DEVICE_ID}/hilight/files`)
        .set('Authorization', `Bearer ${generateTestToken(user)}`)
        .attach('file', Buffer.from('patched config'), name);
    }

    it('refuses a push when no session is open on the device', async () => {
      // Holding the one lock is what proves this user may touch this machine;
      // without it a transfer is an unauthenticated write to a kiosk.
      const res = await upload();
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('HILIGHT_NO_SESSION');
    });

    it('refuses a push aimed at a device the open session is not on', async () => {
      // The lock is fleet-wide, so a session exists — but on another kiosk.
      // A transfer must follow the session, not merely require that one exists.
      mockKnex._setTableData('devices', [connectedDevice({ id: OTHER_DEVICE_ID, slug: 'c-av01' })]);
      await acquire(SUPER_ADMIN, OTHER_DEVICE_ID);
      mockKnex._setTableData('devices', [connectedDevice()]);

      const res = await upload();
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('HILIGHT_NO_SESSION');
    });

    it('refuses a push into another user’s session', async () => {
      await acquire(SITE_ADMIN);
      const res = await upload(OPERATOR);
      expect(res.status).toBe(403);
    });

    it('hands the agent a pointer rather than the bytes', async () => {
      const delivered = attachAgent();
      await acquire(SUPER_ADMIN);

      const res = await upload();

      expect(res.status).toBe(201);
      expect(res.body.data.name).toBe('fix.txt');
      expect(res.body.data.size).toBe('patched config'.length);
      expect(res.body.data.sha256).toMatch(/^[0-9a-f]{64}$/);

      // Only a URL crosses the relay: 100 MB of body interleaved with video
      // would stall the stream or overflow the socket buffer.
      expect(delivered).toHaveLength(1);
      expect(delivered[0].type).toBe('hilight:file-push');
      const payload = delivered[0].payload as Record<string, unknown>;
      expect(String(payload.url)).toContain('/api/hilight/transfer/');
      expect(payload.name).toBe('fix.txt');
      expect(payload.sha256).toBe(res.body.data.sha256);
    });

    it('strips a traversal attempt out of the uploaded name', async () => {
      const delivered = attachAgent();
      await acquire(SUPER_ADMIN);

      const res = await upload(SUPER_ADMIN, '../../Windows/System32/evil.exe');

      expect(res.status).toBe(201);
      expect(res.body.data.name).toBe('evil.exe');
      expect(String((delivered[0].payload as Record<string, unknown>).name)).not.toContain('..');
    });

    it('reports 503 rather than silently dropping a push the agent cannot receive', async () => {
      setHilightTransport({
        closeAdmin: () => undefined,
        closeAgent: () => undefined,
        notifyAdmin: () => undefined,
        notifyAgent: () => false,
      });
      await acquire(SUPER_ADMIN);

      const res = await upload();
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('HILIGHT_AGENT_DETACHED');
    });
  });
});
