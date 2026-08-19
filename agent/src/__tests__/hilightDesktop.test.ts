import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

import { FileTransfer, CHUNK_BYTES, MAX_FILE_BYTES } from '../services/hilight/fileTransfer.js';
import { HelperLauncher } from '../services/hilight/helperLauncher.js';
import { probeCapabilities } from '../lib/capabilities.js';
import { FrameType } from '../lib/hilightProtocol.js';

vi.mock('../lib/platform.js', () => ({
  getPlatform: vi.fn(() => 'windows'),
}));

const logger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as import('../lib/logger.js').Logger;

// ═════════════════════════════════════════════════════════════════════════════
// File transfer sandbox — the one function between a browser field and the disk
// ═════════════════════════════════════════════════════════════════════════════

describe('FileTransfer.resolveSafePath', () => {
  let root: string;
  let transfer: FileTransfer;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'hilight-transfer-'));
    transfer = new FileTransfer(logger);
    // The sandbox root is platform-fixed in production; point it at a temp dir
    // so the traversal assertions run against a real filesystem.
    (transfer as unknown as { root: string }).root = root;
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('accepts an ordinary file name', () => {
    expect(transfer.resolveSafePath('crash-dump.txt')).toBe(join(root, 'crash-dump.txt'));
  });

  it.each([
    ['..\\..\\Windows\\System32\\drivers\\etc\\hosts', 'parent traversal'],
    ['../../../etc/passwd', 'posix traversal'],
    ['C:\\Program Files\\Lightman\\Agent\\dist\\index.js', 'absolute path into the agent'],
    ['sub/dir/file.txt', 'nested path'],
  ])('confines %s (%s) to the sandbox', (candidate) => {
    // Every one of these must resolve inside the sandbox or be refused —
    // writing into the agent's own dist/ is remote code execution on restart.
    let resolved: string | null = null;
    try {
      resolved = transfer.resolveSafePath(candidate);
    } catch {
      resolved = null;
    }
    if (resolved !== null) {
      expect(resolved.startsWith(root)).toBe(true);
      expect(resolved.includes('System32')).toBe(false);
      expect(resolved.toLowerCase().includes('program files')).toBe(false);
    }
  });

  it('refuses an NTFS alternate data stream', () => {
    // "notes.txt:payload.exe" writes a hidden stream that survives a directory
    // listing entirely.
    expect(() => transfer.resolveSafePath('notes.txt:payload.exe')).toThrow(/invalid/i);
  });

  it('refuses reserved DOS device names', () => {
    expect(() => transfer.resolveSafePath('CON')).toThrow(/reserved/i);
    expect(() => transfer.resolveSafePath('lpt1.txt')).toThrow(/reserved/i);
  });

  it('refuses an empty or over-long name', () => {
    expect(() => transfer.resolveSafePath('')).toThrow();
    expect(() => transfer.resolveSafePath('a'.repeat(300))).toThrow(/too long/i);
  });

  it('refuses a name containing a NUL byte', () => {
    expect(() => transfer.resolveSafePath('good.txt\0.exe')).toThrow(/invalid/i);
  });

  it('refuses the boot and paging files that share the drive root', () => {
    // The root is now C:\ itself, so these sit alongside real transfers and a
    // mis-clicked delete would be unrecoverable.
    expect(() => transfer.resolveSafePath('pagefile.sys')).toThrow(/system file/i);
    expect(() => transfer.resolveSafePath('BOOTMGR')).toThrow(/system file/i);
  });
});

describe('FileTransfer transfers', () => {
  let root: string;
  let transfer: FileTransfer;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'hilight-transfer-'));
    transfer = new FileTransfer(logger);
    (transfer as unknown as { root: string }).root = root;
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes, lists and deletes inside the sandbox', async () => {
    await transfer.write('note.txt', Buffer.from('hello'));
    expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('hello');

    const listed = (await transfer.list()) as { files: Array<{ name: string; size: number }> };
    expect(listed.files.map((f) => f.name)).toContain('note.txt');
    expect(listed.files.find((f) => f.name === 'note.txt')?.size).toBe(5);

    await transfer.remove('note.txt');
    expect(existsSync(join(root, 'note.txt'))).toBe(false);
  });

  it('hides drive-root system files from the listing', async () => {
    writeFileSync(join(root, 'hiberfil.sys'), 'not really');
    await transfer.write('note.txt', Buffer.from('hello'));

    const listed = (await transfer.list()) as { files: Array<{ name: string }> };
    const names = listed.files.map((f) => f.name);
    expect(names).toContain('note.txt');
    expect(names).not.toContain('hiberfil.sys');
  });

  it('refuses a write above the size cap', async () => {
    const tooBig = Buffer.alloc(MAX_FILE_BYTES + 1);
    await expect(transfer.write('big.bin', tooBig)).rejects.toThrow(/larger than/i);
  });

  it('streams a file as ordered FILE_CHUNK frames with a checksum', async () => {
    const bytes = Buffer.alloc(CHUNK_BYTES + 1024, 7);
    writeFileSync(join(root, 'payload.bin'), bytes);

    const chunks: Buffer[] = [];
    const seqs: number[] = [];
    let meta: Record<string, unknown> | null = null;
    let done: Record<string, unknown> | null = null;

    await transfer.stream('payload.bin', {
      onMeta: (m) => {
        meta = m;
      },
      onChunk: (header, chunk) => {
        expect(header.type).toBe(FrameType.FILE_CHUNK);
        seqs.push(header.seq);
        chunks.push(chunk);
        return true;
      },
      onDone: (summary) => {
        done = summary;
      },
    });

    expect(meta).toMatchObject({ name: 'payload.bin', size: bytes.length, chunks: 2 });
    // Ordering is the transfer's integrity guarantee — the relay preserves it
    // and never drops FILE_CHUNK, so the receiver just concatenates.
    expect(seqs).toEqual([1, 2]);
    expect(Buffer.concat(chunks).equals(bytes)).toBe(true);
    expect(done).toMatchObject({ chunks: 2, size: bytes.length });
    expect(String((done as unknown as { sha256: string }).sha256)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses to stream a name that escapes the sandbox', async () => {
    await expect(
      transfer.stream('../../secrets.txt', {
        onMeta: () => undefined,
        onChunk: () => true,
        onDone: () => undefined,
      })
    ).rejects.toThrow();
  });

  it('refuses a server fetch with no device credentials', async () => {
    await expect(
      transfer.fetchFromServer({ url: 'http://server/api/hilight/transfer/x', name: 'a.txt' })
    ).rejects.toThrow(/credentials/i);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Helper launcher — must degrade honestly rather than claim desktop capture
// ═════════════════════════════════════════════════════════════════════════════

describe('HelperLauncher', () => {
  it('reports windows-only off Windows', async () => {
    const launcher = new HelperLauncher(logger);
    Object.defineProperty(launcher, 'isWindows', { get: () => false });
    const probe = await launcher.probe();
    expect(probe).toEqual({ available: false, reason: 'windows-only' });
  });

  it('names the pipe under the Windows pipe namespace', () => {
    const launcher = new HelperLauncher(logger);
    expect(launcher.pipePath).toBe('\\\\.\\pipe\\hilight-remote');
  });

  it('never reports the helper ready just because a task is registered', async () => {
    // The task can say Running while the script died inside Add-Type; only a
    // listening pipe proves the helper is actually there.
    const launcher = new HelperLauncher(logger);
    vi.spyOn(launcher, 'findScript').mockReturnValue('C:\\fake\\hilight-helper.ps1');
    vi.spyOn(launcher, 'isPipeReady').mockReturnValue(false);
    vi.spyOn(launcher, 'interactiveUser').mockReturnValue('kiosk');
    const status = await launcher.status();
    expect(status.pipeReady).toBe(false);
    expect(status.reason).toMatch(/helper-not-(installed|running)/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Capabilities with a desktop probe
// ═════════════════════════════════════════════════════════════════════════════

describe('probeCapabilities with desktop', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => [
        { type: 'page', url: 'http://localhost:3403/display/a', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/a' },
      ],
    })) as unknown as typeof fetch;
  });

  it('offers desktop mode and clipboard only when the helper is up', async () => {
    const caps = await probeCapabilities(1, { available: true, screens: 2 });
    expect(caps.hilight.modes).toEqual(['cdp', 'desktop']);
    expect(caps.hilight.desktop.available).toBe(true);
    // CDP sees the page, which has no Windows clipboard to read.
    expect(caps.hilight.clipboard).toBe(true);
    expect(caps.hilight.multiScreen).toBe(true);
  });

  it('passes the helper reason through so the UI can explain itself', async () => {
    const caps = await probeCapabilities(1, {
      available: false,
      reason: 'no-interactive-session',
    });
    expect(caps.hilight.modes).toEqual(['cdp']);
    expect(caps.hilight.desktop).toEqual({
      available: false,
      reason: 'no-interactive-session',
    });
    expect(caps.hilight.clipboard).toBe(false);
  });

  it('still offers file transfer with no capture mode at all', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED');
    }) as unknown as typeof fetch;
    const caps = await probeCapabilities(1, { available: false, reason: 'helper-not-installed' });
    expect(caps.hilight.modes).toEqual([]);
    // Transfers are the agent's own filesystem work, not a capture concern.
    expect(caps.hilight.fileTransfer).toBe(true);
  });
});
