import { execFile } from 'child_process';
import { z } from 'zod';
import type { CommandHandler } from '../lib/types.js';
import type { Logger } from '../lib/logger.js';

const ShellArgsSchema = z.object({
  command: z.string().min(1),
  timeoutMs: z.number().int().positive().max(120_000).optional(),
});

export function registerShellCommands(
  register: (command: string, handler: CommandHandler) => void,
  logger: Logger
): void {
  // system:powershell — run a PowerShell command and return stdout/stderr (Windows only)
  // Uses execFile directly (not exec/cmd.exe shell) so pipe chars in the command
  // are passed verbatim to PowerShell instead of being intercepted by cmd.exe.
  register('system:powershell', async (args) => {
    if (process.platform !== 'win32') {
      return { success: false, error: 'Only available on Windows' };
    }

    const parsed = ShellArgsSchema.safeParse(args ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid args: ${parsed.error.issues.map((i) => i.message).join(', ')}`);
    }

    const { command, timeoutMs = 30_000 } = parsed.data;
    logger.info(`[Shell] PowerShell: ${command}`);

    return new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
        { timeout: timeoutMs, windowsHide: true },
        (err, stdout, stderr) => {
          const exitCode = (err as NodeJS.ErrnoException & { code?: number })?.code ?? 0;
          if (err && !stdout && !stderr) {
            logger.warn(`[Shell] PowerShell error: ${err.message}`);
          }
          resolve({ stdout: stdout.trim(), stderr: stderr.trim(), exitCode, success: !err || exitCode === 0 });
        }
      );
    });
  });
}
