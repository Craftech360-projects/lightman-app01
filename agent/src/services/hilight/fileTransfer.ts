import {
  accessSync,
  constants,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'fs';
import { basename, join, normalize, resolve, sep } from 'path';
import { createHash } from 'crypto';
import { platform } from 'os';
import http from 'http';
import https from 'https';
import type { Logger } from '../../lib/logger.js';
import { FrameType, type FrameHeader } from '../../lib/hilightProtocol.js';

/**
 * File transfer for a remote session, confined to one directory.
 *
 * This is an agent capability rather than a helper or CDP one: the filesystem
 * is not session-bound, so the agent handles it identically in both capture
 * modes and it keeps working when the desktop helper is absent.
 *
 * That directory is the **root of the system drive** — `C:\` on a Windows
 * kiosk. It is deliberately not a user profile: the agent is LocalSystem in
 * Session 0, so `os.homedir()` is `C:\Windows\system32\config\systemprofile`,
 * and the interactive account is worse than useless on a machine whose profile
 * failed to load — Windows signs those in to `C:\Users\TEMP.MACHINE` and throws
 * the whole folder away at logoff, taking any file pushed there with it. The
 * drive root is always present, always writable by SYSTEM, survives a logoff,
 * and is the first thing an operator sees from the remote desktop they are
 * already driving.
 *
 * Everything stays inside that one directory, in *both* directions, and only
 * files sitting directly in it are visible — never a subdirectory. The admin
 * never names a path: they name a file in the root, and the name is resolved
 * here. That is what rules out the obvious escalation, a write into
 * `C:\Lightman\Agent\dist`, which is remote code execution against the agent
 * itself on its next restart.
 *
 * To retrieve a file that isn't already there, the admin copies it to the drive
 * root using the remote desktop. Their existing control of the machine is the
 * authorisation, not a path parameter.
 */

const POSIX_ROOT = '/var/lib/lightman/hilight-transfer';

/**
 * Boot and paging files that live in the drive root and are not transfers.
 *
 * A profile folder held nothing but the operator's own files; the drive root
 * does not, so these are hidden from the listing and refused by name — the
 * panel's delete button is one mis-click from `bootmgr`, and pagefile.sys has
 * no business being offered as a 16 GB download.
 */
const PROTECTED_ROOT_FILES = new Set([
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'bootmgr',
  'bootnxt',
  'bootsect.bak',
  'ntldr',
  'ntdetect.com',
  'boot.ini',
  'io.sys',
  'msdos.sys',
  'config.sys',
  'autoexec.bat',
  'dumpstack.log',
  'dumpstack.log.tmp',
]);

/** 1 MiB fits comfortably inside the relay's 4 MiB maxPayload. */
export const CHUNK_BYTES = 1024 * 1024;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
/** One at a time: a kiosk is streaming video while this runs. */
const MAX_CONCURRENT = 1;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

export interface TransferFile {
  name: string;
  size: number;
  modified: string;
}

export interface StreamCallbacks {
  onMeta: (meta: Record<string, unknown>) => void;
  /** Return false when the socket is behind, so we can stop reading. */
  onChunk: (header: FrameHeader, chunk: Buffer) => boolean;
  onDone: (summary: Record<string, unknown>) => void;
}

export interface FileTransferOptions {
  serverUrl?: string;
  apiKey?: string;
  /** The auto-login account, from the helper launcher. Reported in status so
   *  an operator knows who is at the console; it no longer selects the root. */
  getInteractiveUser?: () => string | null;
}

export class FileTransfer {
  private logger: Logger;
  private cachedRoot: string | null = null;
  private active = 0;
  private aborted = false;
  private opts: FileTransferOptions = {};

  constructor(logger: Logger, opts: FileTransferOptions = {}) {
    this.logger = logger;
    this.opts = opts;
  }

  configure(opts: FileTransferOptions): void {
    this.opts = { ...this.opts, ...opts };
    this.cachedRoot = null;
  }

  get isSupported(): boolean {
    return true;
  }

  /**
   * Where transfers live: the root of the system drive.
   *
   * Read from `SystemDrive` rather than hard-coded, because a kiosk imaged onto
   * another letter would otherwise silently write to a drive nobody is looking
   * at. Cached after the first call — unlike a user profile, this answer cannot
   * change between a cold boot and a logon.
   */
  get root(): string {
    if (this.cachedRoot) return this.cachedRoot;
    if (platform() !== 'win32') return POSIX_ROOT;
    // `SystemDrive` is "C:" with no separator, and a bare "C:" means that
    // drive's *current directory*, not its root. join() supplies the separator.
    this.cachedRoot = join(process.env.SystemDrive || 'C:', sep);
    return this.cachedRoot;
  }

  /**
   * What the root resolved to and whether it can actually be written, for when
   * a file lands somewhere unexpected and nobody can say why without logging
   * into the kiosk.
   */
  probe(): Record<string, unknown> {
    const root = this.root;
    let writable = false;
    let error: string | null = null;
    try {
      accessSync(root, constants.W_OK);
      writable = true;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    return { platform: platform(), systemDrive: process.env.SystemDrive ?? null, root, writable, error };
  }

  /** For tests, which must point this at a temp dir rather than the drive root. */
  set root(value: string) {
    this.cachedRoot = value;
  }

  get sandboxRoot(): string {
    return this.root;
  }

  status(): Record<string, unknown> {
    const root = this.root;
    return {
      root,
      // Informational now that the root is fixed: an operator still wants to
      // know which account is at the console before they push a file.
      interactiveUser: this.opts.getInteractiveUser?.() ?? null,
      active: this.active,
      maxBytes: MAX_FILE_BYTES,
      probe: this.probe(),
    };
  }

  abortAll(): void {
    this.aborted = true;
    this.active = 0;
  }

  /**
   * Resolve a caller-supplied name to a real path inside the sandbox.
   *
   * `basename` alone is not enough — it leaves Windows alternate data streams
   * (`log.txt:hidden`) and device names — so the resolved path is checked
   * against the sandbox prefix afterwards. Belt and braces, because this is the
   * one function standing between a browser field and the filesystem.
   */
  resolveSafePath(name: string): string {
    const raw = String(name || '').trim();
    if (!raw) throw new Error('No file name given');
    if (raw.length > 255) throw new Error('File name is too long');

    const leaf = basename(normalize(raw));
    if (!leaf || leaf === '.' || leaf === '..') throw new Error('Invalid file name');
    if (leaf.includes('\0')) throw new Error('Invalid file name');
    // NTFS alternate data streams: "notes.txt:evil.exe" writes a hidden stream.
    if (platform() === 'win32' && leaf.includes(':')) throw new Error('Invalid file name');
    // Reserved DOS device names resolve to hardware, not files.
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(leaf)) throw new Error('Reserved file name');
    if (PROTECTED_ROOT_FILES.has(leaf.toLowerCase())) throw new Error('That is a system file, not a transfer');

    const root = resolve(this.root);
    const full = resolve(root, leaf);
    // A drive root already ends in a separator, so appending another one
    // would give a doubled prefix that matches nothing, and every file under
    // the root would be rejected as an escape.
    const prefix = root.endsWith(sep) ? root : root + sep;
    if (full !== root && !full.startsWith(prefix)) {
      throw new Error('Path escapes the transfer directory');
    }
    return full;
  }

  private ensureRoot(): void {
    if (!existsSync(this.root)) mkdirSync(this.root, { recursive: true });
  }

  // --- Listing ---

  async list(): Promise<Record<string, unknown>> {
    this.ensureRoot();
    const files: TransferFile[] = [];
    try {
      for (const entry of readdirSync(this.root)) {
        if (PROTECTED_ROOT_FILES.has(entry.toLowerCase())) continue;
        try {
          const info = statSync(join(this.root, entry));
          if (!info.isFile()) continue;
          files.push({ name: entry, size: info.size, modified: info.mtime.toISOString() });
        } catch {
          /* vanished between readdir and stat */
        }
      }
    } catch (err) {
      this.logger.warn(`[HiLight] Could not list the transfer directory: ${err instanceof Error ? err.message : String(err)}`);
    }
    files.sort((a, b) => b.modified.localeCompare(a.modified));
    return { root: this.root, files };
  }

  async remove(name: string): Promise<Record<string, unknown>> {
    const full = this.resolveSafePath(name);
    try {
      unlinkSync(full);
      this.logger.info(`[HiLight] Deleted transfer file ${basename(full)}`);
    } catch (err) {
      throw new Error(`Could not delete the file: ${err instanceof Error ? err.message : String(err)}`);
    }
    return this.list();
  }

  // --- Device -> admin ---

  /**
   * Stream a sandbox file to the admin as FILE_CHUNK frames.
   *
   * The relay never drops FILE_CHUNK under backpressure (dropping one corrupts
   * the transfer), so the chunk size and the one-at-a-time rule are what keep
   * a big file from monopolising the socket.
   */
  async stream(name: string, cbs: StreamCallbacks): Promise<void> {
    if (this.active >= MAX_CONCURRENT) throw new Error('Another transfer is already running');
    const full = this.resolveSafePath(name);
    const info = statSync(full);
    if (!info.isFile()) throw new Error('Not a file');
    if (info.size > MAX_FILE_BYTES) throw new Error(`File is larger than the ${MAX_FILE_BYTES / 1024 / 1024} MB limit`);

    this.active += 1;
    this.aborted = false;
    const hash = createHash('sha256');
    let seq = 0;
    let sent = 0;

    cbs.onMeta({
      name: basename(full),
      size: info.size,
      chunkBytes: CHUNK_BYTES,
      chunks: Math.max(1, Math.ceil(info.size / CHUNK_BYTES)),
    });

    try {
      const stream = createReadStream(full, { highWaterMark: CHUNK_BYTES });
      for await (const piece of stream) {
        if (this.aborted) throw new Error('Transfer aborted');
        const chunk = piece as Buffer;
        hash.update(chunk);
        seq += 1;
        sent += chunk.length;
        cbs.onChunk(
          {
            type: FrameType.FILE_CHUNK,
            screenIndex: 0,
            seq,
            captureTs: Date.now() >>> 0,
            // Repurposed for the chunk index, so a receiver can order and
            // count chunks without parsing the payload.
            width: seq & 0xffff,
            height: Math.max(1, Math.ceil(info.size / CHUNK_BYTES)) & 0xffff,
          },
          chunk
        );
      }
      cbs.onDone({
        name: basename(full),
        size: sent,
        chunks: seq,
        sha256: hash.digest('hex'),
      });
      this.logger.info(`[HiLight] Sent ${basename(full)} (${sent} bytes) to the admin`);
    } finally {
      this.active = Math.max(0, this.active - 1);
    }
  }

  // --- Admin -> device ---

  /** Land bytes already in memory (used by tests and small pushes). */
  async write(name: string, data: Buffer): Promise<Record<string, unknown>> {
    if (data.length > MAX_FILE_BYTES) {
      throw new Error(`File is larger than the ${MAX_FILE_BYTES / 1024 / 1024} MB limit`);
    }
    this.ensureRoot();
    const full = this.resolveSafePath(name);
    writeFileSync(full, data);
    this.logger.info(`[HiLight] Received ${basename(full)} (${data.length} bytes)`);
    return { name: basename(full), size: data.length, path: full };
  }

  /**
   * Fetch a pushed file from the server.
   *
   * The bytes go over HTTP rather than the relay because the relay is a
   * frame path: a 100 MB upload interleaved with video would either stall the
   * stream or blow the socket buffer. This reuses the same device-token
   * download the agent already performs for its own updates.
   */
  async fetchFromServer(args: {
    url: string;
    name: string;
    size?: number;
    sha256?: string;
  }): Promise<Record<string, unknown>> {
    if (this.active >= MAX_CONCURRENT) throw new Error('Another transfer is already running');
    const apiKey = this.opts.apiKey;
    if (!apiKey) throw new Error('The agent has no device credentials to fetch with');

    this.active += 1;
    try {
      const data = await this.httpGet(args.url, apiKey);
      if (args.size !== undefined && data.length !== args.size) {
        throw new Error(`Size mismatch: expected ${args.size} bytes, got ${data.length}`);
      }
      if (args.sha256) {
        const actual = createHash('sha256').update(data).digest('hex');
        if (actual !== args.sha256) throw new Error('Checksum mismatch — the file was not written');
      }
      return this.write(args.name, data);
    } finally {
      this.active = Math.max(0, this.active - 1);
    }
  }

  private httpGet(url: string, apiKey: string): Promise<Buffer> {
    return new Promise((resolvePromise, reject) => {
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        reject(new Error('Invalid download URL'));
        return;
      }
      const client = target.protocol === 'https:' ? https : http;
      const request = client.get(
        target,
        { headers: { Authorization: `Bearer ${apiKey}` }, timeout: DOWNLOAD_TIMEOUT_MS },
        (response) => {
          if (response.statusCode !== 200) {
            response.resume();
            reject(new Error(`Server returned ${response.statusCode} for the transfer`));
            return;
          }
          const parts: Buffer[] = [];
          let total = 0;
          response.on('data', (part: Buffer) => {
            total += part.length;
            if (total > MAX_FILE_BYTES) {
              request.destroy();
              reject(new Error('Transfer exceeded the size limit mid-download'));
              return;
            }
            parts.push(part);
          });
          response.on('end', () => resolvePromise(Buffer.concat(parts)));
          response.on('error', reject);
        }
      );
      request.on('timeout', () => {
        request.destroy();
        reject(new Error('The transfer download timed out'));
      });
      request.on('error', reject);
    });
  }
}
