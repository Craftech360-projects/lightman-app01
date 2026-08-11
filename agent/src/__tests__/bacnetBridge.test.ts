import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mock the BACnet stack ────────────────────────────────────────────────────
// The real client opens a UDP socket; stub it so we can assert on the writes.

const writeProperty = vi.fn(() => Promise.resolve());
const close = vi.fn();
const on = vi.fn();

vi.mock('@bacnet-js/client', () => {
  class MockClient {
    writeProperty = writeProperty;
    close = close;
    on = on;
  }
  return {
    default: MockClient,
    ApplicationTag: { NULL: 0, ENUMERATED: 9, REAL: 4 },
    ObjectType: { ANALOG_VALUE: 2, BINARY_VALUE: 5 },
    PropertyIdentifier: { PRESENT_VALUE: 85 },
  };
});

function createMockWsClient() {
  return { send: vi.fn(), isConnected: vi.fn(() => true) };
}

function createMockLogger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

/** Let the bridge's internal promise chain settle. */
async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

const HOST = '192.168.10.50';

describe('BacnetBridge', () => {
  let wsClient: ReturnType<typeof createMockWsClient>;
  let logger: ReturnType<typeof createMockLogger>;
  let BacnetBridge: typeof import('../services/bacnetBridge.js').BacnetBridge;

  beforeEach(async () => {
    vi.clearAllMocks();
    wsClient = createMockWsClient();
    logger = createMockLogger();
    ({ BacnetBridge } = await import('../services/bacnetBridge.js'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function makeBridge(config: Partial<import('../services/bacnetBridge.js').BacnetBridgeConfig> = {}) {
    return new BacnetBridge({
      wsClient: wsClient as never,
      logger: logger as never,
      config: { host: HOST, ...config },
    });
  }

  it('writes the signal number directly as the object instance', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101]);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(1);
    const [receiver, objectId, propertyId, values, options] = writeProperty.mock.calls[0] as unknown[];
    expect(receiver).toEqual({ address: `${HOST}:47808` });
    expect(objectId).toEqual({ type: 5, instance: 101 }); // BINARY_VALUE
    expect(propertyId).toBe(85); // PRESENT_VALUE
    expect(values).toEqual([{ type: 9, value: 1 }]); // ENUMERATED active
    expect(options).toEqual({ priority: 10 });
  });

  it('releases by writing NULL at the same priority', async () => {
    const bridge = makeBridge({ priority: 8 });
    bridge.start();
    bridge.sync([101]);
    await flush();
    writeProperty.mockClear();

    bridge.sync([]);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(1);
    const [, objectId, , values, options] = writeProperty.mock.calls[0] as unknown[];
    expect(objectId).toEqual({ type: 5, instance: 101 });
    expect(values).toEqual([{ type: 0, value: null }]); // NULL — relinquish
    expect(options).toEqual({ priority: 8 });
  });

  it('lights both zones at once', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101, 202]);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(2);
    const instances = writeProperty.mock.calls.map((c) => (c[1] as { instance: number }).instance);
    expect(instances.sort()).toEqual([101, 202]);
    for (const call of writeProperty.mock.calls) {
      expect(call[3]).toEqual([{ type: 9, value: 1 }]);
    }
  });

  it('releases only the zone that closed, leaving the other lit', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101, 202]);
    await flush();
    writeProperty.mockClear();

    bridge.sync([202]);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(1);
    const [, objectId, , values] = writeProperty.mock.calls[0] as unknown[];
    expect(objectId).toEqual({ type: 5, instance: 101 });
    expect(values).toEqual([{ type: 0, value: null }]);
  });

  it('releases before asserting when the set swaps entirely', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101]);
    await flush();
    writeProperty.mockClear();

    bridge.sync([102]);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(2);
    const [, oldId, , oldValues] = writeProperty.mock.calls[0] as unknown[];
    expect(oldId).toEqual({ type: 5, instance: 101 });
    expect(oldValues).toEqual([{ type: 0, value: null }]);
    const [, newId, , newValues] = writeProperty.mock.calls[1] as unknown[];
    expect(newId).toEqual({ type: 5, instance: 102 });
    expect(newValues).toEqual([{ type: 9, value: 1 }]);
  });

  it('writes nothing when an identical set is re-synced', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101, 202]);
    await flush();
    writeProperty.mockClear();

    // The display re-syncs to feed the watchdog; the lights must not blink.
    bridge.sync([202, 101]);
    await flush();

    expect(writeProperty).not.toHaveBeenCalled();
  });

  it('auto-releases everything when the hold watchdog expires', async () => {
    vi.useFakeTimers();
    const bridge = makeBridge({ holdTimeoutMs: 5000 });
    bridge.start();
    bridge.sync([101, 202]);
    await flush();
    writeProperty.mockClear();

    vi.advanceTimersByTime(5001);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(2);
    for (const call of writeProperty.mock.calls) {
      expect(call[3]).toEqual([{ type: 0, value: null }]);
    }
    expect(logger.warn).toHaveBeenCalled();
  });

  it('re-arms the watchdog on each sync', async () => {
    vi.useFakeTimers();
    const bridge = makeBridge({ holdTimeoutMs: 5000 });
    bridge.start();
    bridge.sync([101]);
    await flush();

    vi.advanceTimersByTime(4000);
    bridge.sync([101]); // refresh
    await flush();
    writeProperty.mockClear();

    // Would have fired at 5000 without the refresh.
    vi.advanceTimersByTime(2000);
    await flush();
    expect(writeProperty).not.toHaveBeenCalled();
  });

  it('stops the watchdog once nothing is held', async () => {
    vi.useFakeTimers();
    const bridge = makeBridge({ holdTimeoutMs: 5000 });
    bridge.start();
    bridge.sync([101]);
    await flush();
    bridge.sync([]);
    await flush();
    writeProperty.mockClear();

    vi.advanceTimersByTime(10_000);
    await flush();
    expect(writeProperty).not.toHaveBeenCalled();
  });

  it('syncing an empty set is a no-op when nothing is held', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([]);
    await flush();
    expect(writeProperty).not.toHaveBeenCalled();
  });

  it('ignores invalid signals rather than writing a bogus instance', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([-1, 1.5]);
    await flush();
    expect(writeProperty).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('keeps valid signals when the set also contains an invalid one', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([-1, 101]);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(1);
    const [, objectId] = writeProperty.mock.calls[0] as unknown[];
    expect(objectId).toEqual({ type: 5, instance: 101 });
  });

  it('writes a REAL level for analogValue fixtures', async () => {
    const bridge = makeBridge({ objectType: 'analogValue', onLevel: 75 });
    bridge.start();
    bridge.sync([7]);
    await flush();

    const [, objectId, , values] = writeProperty.mock.calls[0] as unknown[];
    expect(objectId).toEqual({ type: 2, instance: 7 }); // ANALOG_VALUE
    expect(values).toEqual([{ type: 4, value: 75 }]); // REAL
  });

  it('clamps the analog level to 0-100', async () => {
    const bridge = makeBridge({ objectType: 'analogValue', onLevel: 250 });
    bridge.start();
    bridge.sync([7]);
    await flush();

    const [, , , values] = writeProperty.mock.calls[0] as unknown[];
    expect(values).toEqual([{ type: 4, value: 100 }]);
  });

  it('includes routing when net/adr are configured', async () => {
    const bridge = makeBridge({ net: 2001, adr: [1, 2] });
    bridge.start();
    bridge.sync([101]);
    await flush();

    const [receiver] = writeProperty.mock.calls[0] as unknown[];
    expect(receiver).toEqual({ address: `${HOST}:47808`, net: 2001, adr: [1, 2] });
  });

  it('honours a port embedded in the host', async () => {
    const bridge = makeBridge({ host: '10.0.0.5:47809' });
    bridge.start();
    bridge.sync([1]);
    await flush();

    const [receiver] = writeProperty.mock.calls[0] as unknown[];
    expect(receiver).toEqual({ address: '10.0.0.5:47809' });
  });

  it('relinquishes every held fixture on stop', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101, 202]);
    await flush();
    writeProperty.mockClear();

    bridge.stop();
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(2);
    for (const call of writeProperty.mock.calls) {
      expect(call[3]).toEqual([{ type: 0, value: null }]);
    }
    expect(close).toHaveBeenCalled();
  });

  it('releaseAll relinquishes everything held', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101, 202]);
    await flush();
    writeProperty.mockClear();

    bridge.releaseAll();
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(2);
    for (const call of writeProperty.mock.calls) {
      expect(call[3]).toEqual([{ type: 0, value: null }]);
    }
  });

  it('ignores syncs before start and after stop', async () => {
    const bridge = makeBridge();
    bridge.sync([101]); // not started
    await flush();
    expect(writeProperty).not.toHaveBeenCalled();

    bridge.start();
    bridge.stop();
    await flush();
    writeProperty.mockClear();

    bridge.sync([101]);
    await flush();
    expect(writeProperty).not.toHaveBeenCalled();
  });

  it('reports each change to the server without blocking on it', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101]);
    await flush();

    expect(wsClient.send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'bacnet:event',
        payload: expect.objectContaining({ type: 'bacnet:assert', signal: 101 }),
      }),
    );
  });

  it('survives a telemetry failure — the fixture still gets written', async () => {
    wsClient.send.mockImplementation(() => { throw new Error('server gone'); });
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101]);
    await flush();

    expect(writeProperty).toHaveBeenCalledTimes(1);
  });

  it('survives a failed write without wedging the queue', async () => {
    writeProperty.mockRejectedValueOnce(new Error('APDU timeout'));
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101]);
    await flush();
    expect(logger.error).toHaveBeenCalled();

    // A later command still goes through.
    writeProperty.mockClear();
    bridge.sync([102]);
    await flush();
    expect(writeProperty).toHaveBeenCalled();
  });

  it('reports held signals in status', async () => {
    const bridge = makeBridge();
    bridge.start();
    bridge.sync([101, 202]);
    await flush();

    expect(bridge.status()).toMatchObject({ running: true, heldSignals: [101, 202] });
  });
});
