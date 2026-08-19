import { execFile, execFileSync } from 'child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'fs';
import { createHash, randomBytes } from 'crypto';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { platform } from 'os';
import type { Logger } from '../../lib/logger.js';

const execFileAsync = promisify(execFile);

/**
 * Owns the Session-1 helper's lifecycle.
 *
 * The agent is a LocalSystem service in Session 0, where BitBlt returns a blank
 * desktop and SendInput reaches nothing. The only route to the real screen that
 * needs no native module is a second process in the interactive session, which
 * is what `hilight-helper.ps1` is. This class registers the scheduled task that
 * starts it, keeps it running, and reports honestly when it can't.
 *
 * Registration is idempotent and re-runs on every agent start, so an existing
 * kiosk picks the helper up through the ordinary OTA — no reboot, no installer
 * re-run. The installers wire it too, so a fresh machine is ready immediately.
 */

export const HILIGHT_TASK_NAME = 'HiLight Remote Helper';
export const HILIGHT_PIPE_NAME = 'hilight-remote';

const DATA_DIR = 'C:\\ProgramData\\Lightman';
const TOKEN_PATH = join(DATA_DIR, 'hilight.token');
const STAMP_PATH = join(DATA_DIR, 'hilight-helper.stamp');
const HELPER_LOG = join(DATA_DIR, 'logs', 'hilight-helper.log');

/** Registering a task shells out to PowerShell; don't let it wedge a start-up. */
const REGISTER_TIMEOUT_MS = 45_000;
const QUERY_TIMEOUT_MS = 15_000;
/** After starting the task, how long to wait for the pipe to appear. */
const PIPE_WAIT_MS = 12_000;
const PIPE_POLL_MS = 250;

export interface HelperStatus {
  supported: boolean;
  scriptPath: string | null;
  taskRegistered: boolean;
  taskState: string | null;
  /** The helper only counts as running when its pipe is actually listening. */
  pipeReady: boolean;
  interactiveUser: string | null;
  reason?: string;
}

export class HelperLauncher {
  private logger: Logger;
  private cachedScriptPath: string | null | undefined;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  get isWindows(): boolean {
    return platform() === 'win32';
  }

  get pipePath(): string {
    return `\\\\.\\pipe\\${HILIGHT_PIPE_NAME}`;
  }

  get tokenPath(): string {
    return TOKEN_PATH;
  }

  // --- Discovery ---

  /**
   * `scripts/` ships inside the agent tarball and updater.ts copies it over
   * `current/` on every OTA, so the helper arrives with the agent itself.
   */
  findScript(): string | null {
    if (this.cachedScriptPath !== undefined) return this.cachedScriptPath;

    const candidates = [
      join(process.cwd(), 'scripts', 'hilight-helper.ps1'),
      // dist/services/hilight/helperLauncher.js -> package root
      resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts', 'hilight-helper.ps1'),
      resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'scripts', 'hilight-helper.ps1'),
    ];

    this.cachedScriptPath = candidates.find((p) => existsSync(p)) ?? null;
    if (!this.cachedScriptPath) {
      this.logger.warn('[HiLight] hilight-helper.ps1 not found — desktop mode unavailable');
    }
    return this.cachedScriptPath;
  }

  /**
   * The account the helper must run as. Auto-login means Winlogon knows it; a
   * machine without auto-login has no predictable interactive user, and saying
   * so is better than registering a task that can never fire.
   */
  interactiveUser(): string | null {
    if (!this.isWindows) return null;
    try {
      const out = execFileSync(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon', '/v', 'DefaultUserName'],
        { encoding: 'utf8', timeout: QUERY_TIMEOUT_MS, windowsHide: true }
      );
      const match = out.match(/DefaultUserName\s+REG_SZ\s+(.+)/i);
      const name = match?.[1]?.trim();
      return name || null;
    } catch {
      return null;
    }
  }

  /**
   * Who is at the console *now*, as `DOMAIN\user` or null when nobody is.
   *
   * Winlogon's DefaultUserName is only what auto-login was configured with: a
   * setup script writes it once, and it keeps saying that long after someone
   * signs in as a different account. Where the two disagree this one is the
   * truth, so anything user-specific (a profile directory, say) should prefer
   * it. Deliberately not used to register the helper task — that principal has
   * to survive a reboot with nobody logged in yet, which is exactly the case
   * where this returns null.
   */
  consoleUser(): string | null {
    if (!this.isWindows) return null;
    try {
      const out = execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '(Get-CimInstance -ClassName Win32_ComputerSystem).UserName',
        ],
        { encoding: 'utf8', timeout: QUERY_TIMEOUT_MS, windowsHide: true }
      );
      const name = out.trim();
      return name || null;
    } catch {
      return null;
    }
  }

  /**
   * Windows exposes its named pipes as a directory listing, which is the only
   * way to tell "the helper is listening" from "the task says Running but the
   * script died in Add-Type".
   */
  isPipeReady(): boolean {
    if (!this.isWindows) return false;
    try {
      return readdirSync('\\\\.\\pipe\\').includes(HILIGHT_PIPE_NAME);
    } catch {
      return false;
    }
  }

  // --- Token ---

  /**
   * A fresh secret per helper start.
   *
   * libuv gives a Node-created pipe a NULL DACL and we do not control how every
   * Windows build ACLs the helper's, so the pipe's own permissions are not the
   * only guard: the agent proves it is the agent by presenting this.
   */
  rotateToken(): string {
    const token = randomBytes(32).toString('base64url');
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(TOKEN_PATH, token, { encoding: 'utf8', mode: 0o600 });
    // POSIX mode is advisory on Windows; the real ACL comes from icacls.
    try {
      execFileSync(
        'icacls',
        [TOKEN_PATH, '/inheritance:r', '/grant', 'SYSTEM:(R,W)', '/grant', '*S-1-5-32-544:(R,W)'],
        { timeout: QUERY_TIMEOUT_MS, windowsHide: true, stdio: 'ignore' }
      );
    } catch {
      this.logger.debug('[HiLight] Could not tighten the token ACL — falling back to inherited permissions');
    }
    return token;
  }

  readToken(): string | null {
    try {
      const value = readFileSync(TOKEN_PATH, 'utf8').trim();
      return value || null;
    } catch {
      return null;
    }
  }

  // --- Task lifecycle ---

  async status(): Promise<HelperStatus> {
    const scriptPath = this.findScript();
    const base: HelperStatus = {
      supported: this.isWindows,
      scriptPath,
      taskRegistered: false,
      taskState: null,
      pipeReady: false,
      interactiveUser: null,
    };

    if (!this.isWindows) return { ...base, reason: 'windows-only' };
    if (!scriptPath) return { ...base, reason: 'helper-script-missing' };

    base.interactiveUser = this.interactiveUser();
    base.pipeReady = this.isPipeReady();

    try {
      const { stdout } = await execFileAsync('schtasks', ['/query', '/tn', HILIGHT_TASK_NAME, '/fo', 'list'], {
        timeout: QUERY_TIMEOUT_MS,
        windowsHide: true,
      });
      base.taskRegistered = true;
      base.taskState = stdout.match(/Status:\s+(.+)/i)?.[1]?.trim() ?? null;
    } catch {
      base.taskRegistered = false;
    }

    if (!base.pipeReady) {
      base.reason = base.taskRegistered ? 'helper-not-running' : 'helper-not-installed';
    }
    return base;
  }

  /** What the admin UI needs: can desktop mode work here, and if not, why. */
  async probe(): Promise<{ available: boolean; reason?: string }> {
    if (!this.isWindows) return { available: false, reason: 'windows-only' };
    if (this.isPipeReady()) return { available: true };
    const status = await this.status();
    return { available: status.pipeReady, reason: status.reason || 'helper-not-running' };
  }

  /**
   * Register (or re-register) the task and make sure the helper is listening.
   *
   * Safe to call on every agent start: registration only re-runs when the
   * script's hash changed or the task is missing, so a running helper is not
   * disturbed by an agent restart.
   */
  async ensureRunning(force = false): Promise<HelperStatus> {
    const status = await this.status();
    if (!status.supported || !status.scriptPath) return status;

    const stampChanged = this.updateStamp(status.scriptPath);
    const needsRegister = force || stampChanged || !status.taskRegistered;

    if (needsRegister) {
      const user = status.interactiveUser;
      if (!user) {
        return { ...status, reason: 'no-interactive-session' };
      }
      try {
        await this.registerTask(status.scriptPath, user);
        this.logger.info(`[HiLight] Registered the "${HILIGHT_TASK_NAME}" task for ${user}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(`[HiLight] Could not register the helper task: ${message}`);
        return { ...status, reason: 'task-registration-failed' };
      }
    }

    if (status.pipeReady && !stampChanged && !force) return status;

    // A changed script means the running helper is the old one.
    if (stampChanged || force) await this.stopTask();

    await this.startTask();
    const ready = await this.waitForPipe(PIPE_WAIT_MS);
    const after = await this.status();
    if (!ready) {
      this.logger.warn('[HiLight] Helper task started but its pipe never appeared');
      return { ...after, reason: after.reason || 'helper-did-not-start' };
    }
    this.logger.info('[HiLight] Desktop helper is listening');
    return after;
  }

  async restart(): Promise<HelperStatus> {
    await this.stopTask();
    return this.ensureRunning(true);
  }

  /**
   * Run the helper's own self-test out-of-process.
   *
   * This is the only way to see what the interactive session can actually do —
   * DPI mode, monitor count, real capture cost — from a service that cannot
   * capture anything itself.
   */
  async selfTest(): Promise<Record<string, unknown>> {
    const scriptPath = this.findScript();
    if (!this.isWindows) return { supported: false, reason: 'windows-only' };
    if (!scriptPath) return { supported: false, reason: 'helper-script-missing' };
    try {
      // Run inline, as SYSTEM. That means the numbers describe Session 0's
      // desktop, not the visitor's — so treat this as "does the script load and
      // does every P/Invoke resolve on this box", not as a capture benchmark.
      // The real measurement comes from the running helper's `started` event.
      const { stdout: out } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-SelfTest', '-LogPath', HELPER_LOG],
        { timeout: 60_000, windowsHide: true }
      );
      const json = out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{')).pop();
      return json ? (JSON.parse(json) as Record<string, unknown>) : { supported: true, raw: out.slice(0, 2000) };
    } catch (err) {
      return { supported: true, error: err instanceof Error ? err.message : String(err) };
    }
  }

  // --- Internals ---

  private async registerTask(scriptPath: string, user: string): Promise<void> {
    const argument =
      `-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "${scriptPath}" ` +
      `-PipeName "${HILIGHT_PIPE_NAME}" -TokenPath "${TOKEN_PATH}" -LogPath "${HELPER_LOG}"`;

    // Assembled as a script rather than a one-liner so the quoting survives
    // both cmd and PowerShell parsing.
    const script = [
      `$ErrorActionPreference = 'Stop'`,
      `$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '${argument.replace(/'/g, "''")}'`,
      `$trigger = New-ScheduledTaskTrigger -AtLogOn -User '${user.replace(/'/g, "''")}'`,
      // Interactive + Highest is the pair that matters: it runs inside the
      // logged-on session (so it can see the screen) and elevated (so UIPI
      // doesn't block SendInput into elevated windows).
      `$principal = New-ScheduledTaskPrincipal -UserId '${user.replace(/'/g, "''")}' -LogonType Interactive -RunLevel Highest`,
      // ExecutionTimeLimit Zero = unlimited. The default is 3 days, after which
      // Task Scheduler would silently kill a kiosk's helper.
      `$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries ` +
        `-StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) ` +
        `-RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)`,
      `Register-ScheduledTask -TaskName '${HILIGHT_TASK_NAME}' -Action $action -Trigger $trigger ` +
        `-Principal $principal -Settings $settings -Description 'LIGHTMAN HiLight desktop capture helper' -Force | Out-Null`,
    ].join('; ');

    await execFileAsync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      timeout: REGISTER_TIMEOUT_MS,
      windowsHide: true,
    });
  }

  private async startTask(): Promise<void> {
    try {
      await execFileAsync('schtasks', ['/run', '/tn', HILIGHT_TASK_NAME], {
        timeout: QUERY_TIMEOUT_MS,
        windowsHide: true,
      });
    } catch (err) {
      // 267011 = "task has not yet run"; benign when the task is already going.
      this.logger.debug(`[HiLight] schtasks /run: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async stopTask(): Promise<void> {
    try {
      await execFileAsync('schtasks', ['/end', '/tn', HILIGHT_TASK_NAME], {
        timeout: QUERY_TIMEOUT_MS,
        windowsHide: true,
      });
    } catch {
      /* not running */
    }
  }

  private async waitForPipe(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.isPipeReady()) return true;
      await new Promise((r) => setTimeout(r, PIPE_POLL_MS));
    }
    return false;
  }

  /**
   * Returns true when the on-disk helper differs from the one the running task
   * was registered for — which is exactly what an OTA does, and the signal that
   * the helper must be restarted rather than left on stale code.
   */
  private updateStamp(scriptPath: string): boolean {
    let hash: string;
    try {
      hash = createHash('sha256').update(readFileSync(scriptPath)).digest('hex');
    } catch {
      return false;
    }
    let previous: string | null = null;
    try {
      if (statSync(STAMP_PATH).isFile()) previous = readFileSync(STAMP_PATH, 'utf8').trim();
    } catch {
      previous = null;
    }
    if (previous === hash) return false;
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      writeFileSync(STAMP_PATH, hash, 'utf8');
    } catch {
      /* the worst case is re-registering next start */
    }
    return true;
  }
}
