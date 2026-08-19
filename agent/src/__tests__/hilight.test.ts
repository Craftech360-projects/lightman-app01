import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  packFrame,
  FrameType,
  FRAME_HEADER_BYTES,
  FRAME_MAGIC,
  FRAME_VERSION,
  DEFAULT_STREAM_SETTINGS,
} from '../lib/hilightProtocol.js';
import { validateCdpWsUrl, pickPageTarget, probeCdpPorts } from '../lib/cdp.js';
import { baseCapabilities, probeCapabilities, HILIGHT_PROTOCOL_VERSION } from '../lib/capabilities.js';

vi.mock('../lib/platform.js', () => ({
  getPlatform: vi.fn(() => 'windows'),
}));

// ═════════════════════════════════════════════════════════════════════════════
// Frame packing — must stay byte-identical to the server's decoder
// ═════════════════════════════════════════════════════════════════════════════

describe('packFrame', () => {
  const header = {
    type: FrameType.KEYFRAME,
    screenIndex: 3,
    seq: 123456,
    captureTs: 1_700_000_000,
    width: 1920,
    height: 1080,
  } as const;

  it('writes the 16-byte header ahead of the payload', () => {
    const payload = Buffer.from('jpeg-bytes');
    const packed = packFrame(header, payload);

    expect(packed.length).toBe(FRAME_HEADER_BYTES + payload.length);
    expect(packed.readUInt8(0)).toBe(FRAME_MAGIC);
    expect(packed.readUInt8(1)).toBe(FRAME_VERSION);
    expect(packed.readUInt8(2)).toBe(FrameType.KEYFRAME);
    expect(packed.readUInt8(3)).toBe(3);
    expect(packed.readUInt32LE(4)).toBe(123456);
    expect(packed.readUInt32LE(8)).toBe(1_700_000_000);
    expect(packed.readUInt16LE(12)).toBe(1920);
    expect(packed.readUInt16LE(14)).toBe(1080);
    expect(packed.subarray(FRAME_HEADER_BYTES).toString()).toBe('jpeg-bytes');
  });

  it('does not corrupt the payload for a large frame', () => {
    const payload = Buffer.alloc(512 * 1024, 0xab);
    const packed = packFrame(header, payload);
    expect(packed.subarray(FRAME_HEADER_BYTES).equals(payload)).toBe(true);
  });

  it('masks an over-wide sequence number rather than throwing', () => {
    const packed = packFrame({ ...header, seq: 0xffffffff }, Buffer.alloc(1));
    expect(packed.readUInt32LE(4)).toBe(0xffffffff);
  });

  it('ships a conservative default so a 4K kiosk does not saturate the LAN', () => {
    expect(DEFAULT_STREAM_SETTINGS.fps).toBeLessThanOrEqual(15);
    expect(DEFAULT_STREAM_SETTINGS.maxWidth).toBeLessThanOrEqual(1920);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// CDP guards
// ═════════════════════════════════════════════════════════════════════════════

describe('validateCdpWsUrl', () => {
  it('accepts a loopback URL on the expected port', () => {
    expect(() => validateCdpWsUrl('ws://127.0.0.1:9222/devtools/page/A', 9222)).not.toThrow();
    expect(() => validateCdpWsUrl('ws://localhost:9223/devtools/page/A', 9223)).not.toThrow();
  });

  it('rejects a non-local host — Chrome hands us this URL, so it is untrusted', () => {
    expect(() => validateCdpWsUrl('ws://evil.example.com:9222/x', 9222)).toThrow('non-local host');
  });

  it('rejects a port mismatch', () => {
    expect(() => validateCdpWsUrl('ws://127.0.0.1:1234/x', 9222)).toThrow('port mismatch');
  });

  it('rejects a non-ws protocol', () => {
    expect(() => validateCdpWsUrl('http://127.0.0.1:9222/x', 9222)).toThrow('protocol');
  });

  it('rejects unparseable input', () => {
    expect(() => validateCdpWsUrl('not a url', 9222)).toThrow('Invalid CDP WebSocket URL');
  });
});

describe('pickPageTarget', () => {
  it('prefers a real http page over a devtools or about: target', () => {
    const chosen = pickPageTarget([
      { type: 'page', url: 'about:blank', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/a' },
      { type: 'page', url: 'http://localhost:3403/display/a-av03', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/b' },
    ]);
    expect(chosen?.webSocketDebuggerUrl).toBe('ws://127.0.0.1:9222/b');
  });

  it('falls back to the first page when none is http', () => {
    const chosen = pickPageTarget([
      { type: 'page', url: 'about:blank', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/a' },
    ]);
    expect(chosen?.webSocketDebuggerUrl).toBe('ws://127.0.0.1:9222/a');
  });

  it('ignores non-page targets like service workers', () => {
    expect(
      pickPageTarget([
        { type: 'service_worker', url: 'http://x/sw.js', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/sw' },
      ])
    ).toBeUndefined();
  });

  it('ignores a page with no debugger URL', () => {
    expect(pickPageTarget([{ type: 'page', url: 'http://x', webSocketDebuggerUrl: '' }])).toBeUndefined();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Port probing + capabilities — these must REPORT reality, not assume it
// ═════════════════════════════════════════════════════════════════════════════

describe('probeCdpPorts', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('reports each port independently instead of failing the batch', async () => {
    globalThis.fetch = vi.fn(async (url: unknown) => {
      if (String(url).includes('9222')) {
        return {
          ok: true,
          json: async () => [
            { type: 'page', url: 'http://localhost:3403/display/a', title: 'A', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/a' },
          ],
        };
      }
      throw new Error('connect ECONNREFUSED');
    }) as unknown as typeof fetch;

    const results = await probeCdpPorts([9222, 9223]);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ port: 9222, ok: true, title: 'A' });
    expect(results[1]).toMatchObject({ port: 9223, ok: false });
    expect(results[1].error).toContain('ECONNREFUSED');
  });

  it('treats a reachable port with no page target as unavailable', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => [] })) as unknown as typeof fetch;
    const [result] = await probeCdpPorts([9222]);
    expect(result).toMatchObject({ port: 9222, ok: false, error: 'no page target' });
  });

  it('treats a non-200 response as unavailable', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500 })) as unknown as typeof fetch;
    const [result] = await probeCdpPorts([9222]);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('500');
  });
});

describe('capabilities', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('starts pessimistic — nothing is claimed before it is probed', () => {
    const caps = baseCapabilities();
    expect(caps.hilight.version).toBe(HILIGHT_PROTOCOL_VERSION);
    expect(caps.hilight.modes).toEqual([]);
    expect(caps.hilight.cdp.available).toBe(false);
    expect(caps.hilight.desktop.available).toBe(false);
  });

  it('enables cdp mode only when a port really answers', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => [
        { type: 'page', url: 'http://localhost:3403/display/a', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/a' },
      ],
    })) as unknown as typeof fetch;

    const caps = await probeCapabilities(1);
    expect(caps.hilight.cdp).toEqual({ available: true, ports: [9222] });
    expect(caps.hilight.modes).toContain('cdp');
    expect(caps.hilight.multiScreen).toBe(false);
  });

  it('reports multiScreen when more than one Chrome answers', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => [
        { type: 'page', url: 'http://localhost:3403/display/a', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/a' },
      ],
    })) as unknown as typeof fetch;

    const caps = await probeCapabilities(3);
    expect(caps.hilight.cdp.ports).toEqual([9222, 9223, 9224]);
    expect(caps.hilight.multiScreen).toBe(true);
  });

  it('claims nothing when Chrome is not reachable at all', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED');
    }) as unknown as typeof fetch;

    const caps = await probeCapabilities(2);
    expect(caps.hilight.cdp.available).toBe(false);
    expect(caps.hilight.modes).toEqual([]);
  });

  it('bounds the probe so a bad screen count cannot fan out', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => [] })) as unknown as typeof fetch;
    const caps = await probeCapabilities(999);
    expect(caps.hilight.cdp.ports.length).toBe(0);
    expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(8);
  });
});
