import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Fake CDP endpoint. Unlike the mock in commands.test.ts (which only answers
 * Page.captureScreenshot) this one records every request and lets a test reply
 * out of order, which is the whole point of id multiplexing.
 */
const sockets: MockWebSocket[] = [];

class MockWebSocket {
  handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  sent: Array<{ id: number; method: string; params: Record<string, unknown> }> = [];
  closed = false;

  constructor(public url: string) {
    sockets.push(this);
    process.nextTick(() => this.emit('open'));
  }

  on(event: string, handler: (...args: unknown[]) => void): this {
    const list = this.handlers.get(event) || [];
    list.push(handler);
    this.handlers.set(event, list);
    return this;
  }

  emit(event: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(event) || []) handler(...args);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  close(): void {
    this.closed = true;
  }

  /** Push a CDP response or event down to the client. */
  deliver(message: Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(message)));
  }
}

vi.mock('ws', () => ({ default: MockWebSocket }));

const { CdpSession } = await import('../lib/cdp.js');

describe('CdpSession', () => {
  beforeEach(() => {
    sockets.length = 0;
  });

  async function connect() {
    const session = await CdpSession.connect('ws://127.0.0.1:9222/devtools/page/A', 9222);
    return { session, socket: sockets[sockets.length - 1] };
  }

  it('validates the URL before opening a socket', async () => {
    await expect(
      CdpSession.connect('ws://10.0.0.5:9222/devtools/page/A', 9222)
    ).rejects.toThrow('non-local host');
    expect(sockets).toHaveLength(0);
  });

  it('resolves each request with its own reply, out of order', async () => {
    const { session, socket } = await connect();

    const first = session.send('Page.getLayoutMetrics');
    const second = session.send('Page.captureScreenshot', { format: 'jpeg' });

    expect(socket.sent).toHaveLength(2);
    const [reqA, reqB] = socket.sent;
    expect(reqA.id).not.toBe(reqB.id);

    // Reply to the SECOND request first — the classic multiplexing trap.
    socket.deliver({ id: reqB.id, result: { data: 'abc' } });
    socket.deliver({ id: reqA.id, result: { cssLayoutViewport: { clientWidth: 1920 } } });

    await expect(second).resolves.toEqual({ data: 'abc' });
    await expect(first).resolves.toEqual({ cssLayoutViewport: { clientWidth: 1920 } });
  });

  it('rejects only the request that errored', async () => {
    const { session, socket } = await connect();

    const failing = session.send('Page.startScreencast');
    const ok = session.send('Page.enable');
    const [reqA, reqB] = socket.sent;

    socket.deliver({ id: reqA.id, error: { message: 'Not allowed' } });
    socket.deliver({ id: reqB.id, result: {} });

    await expect(failing).rejects.toThrow('CDP error: Not allowed');
    await expect(ok).resolves.toEqual({});
  });

  it('fans protocol events out to subscribers', async () => {
    const { session, socket } = await connect();

    const frames: Array<Record<string, unknown>> = [];
    const unsubscribe = session.on('Page.screencastFrame', (params) => frames.push(params));

    socket.deliver({ method: 'Page.screencastFrame', params: { data: 'one', sessionId: 1 } });
    socket.deliver({ method: 'Page.screencastFrame', params: { data: 'two', sessionId: 2 } });

    expect(frames).toEqual([
      { data: 'one', sessionId: 1 },
      { data: 'two', sessionId: 2 },
    ]);

    unsubscribe();
    socket.deliver({ method: 'Page.screencastFrame', params: { data: 'three' } });
    expect(frames).toHaveLength(2);
  });

  it('keeps delivering to other listeners when one throws', async () => {
    const { session, socket } = await connect();
    const seen: string[] = [];

    session.on('Page.screencastFrame', () => {
      throw new Error('bad listener');
    });
    session.on('Page.screencastFrame', () => seen.push('ok'));

    socket.deliver({ method: 'Page.screencastFrame', params: {} });
    expect(seen).toEqual(['ok']);
  });

  it('ignores a malformed frame instead of tearing the session down', async () => {
    const { session, socket } = await connect();
    socket.emit('message', Buffer.from('}{not json'));
    expect(session.isOpen).toBe(true);
  });

  it('sends notifications without registering a pending request', async () => {
    const { session, socket } = await connect();

    session.notify('Page.screencastFrameAck', { sessionId: 7 });
    expect(socket.sent[0].method).toBe('Page.screencastFrameAck');

    // A reply to a notify must not blow up on a missing pending entry.
    socket.deliver({ id: socket.sent[0].id, result: {} });
    expect(session.isOpen).toBe(true);
  });

  it('fails outstanding requests when the socket closes', async () => {
    const { session, socket } = await connect();
    const pending = session.send('Page.captureScreenshot');

    socket.emit('close');

    await expect(pending).rejects.toThrow('CDP connection closed');
    expect(session.isOpen).toBe(false);
  });

  it('notifies close handlers exactly once', async () => {
    const { session, socket } = await connect();
    const onClose = vi.fn();
    session.onClose(onClose);

    socket.emit('close');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('refuses to send after close', async () => {
    const { session } = await connect();
    session.close();
    await expect(session.send('Page.enable')).rejects.toThrow('CDP session is closed');
    expect(session.isOpen).toBe(false);
  });

  it('times out a request that never gets a reply', async () => {
    const { session } = await connect();
    await expect(session.send('Page.enable', {}, 10)).rejects.toThrow('timed out after 10ms');
  });
});
