import { execFile } from 'child_process';
import type { CommandHandler } from '../lib/types.js';
import { getPlatform } from '../lib/platform.js';
import type { Logger } from '../lib/logger.js';

function execFilePromise(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr || err.message));
        return;
      }
      resolve(stdout.trim());
    });
  });
}

/**
 * Detect the primary connected display output name from xrandr.
 */
async function getConnectedDisplay(): Promise<string> {
  const output = await execFilePromise('xrandr', []);
  const match = output.match(/^(\S+)\s+connected/m);
  if (!match) {
    throw new Error('No connected display found');
  }
  return match[1];
}

export function registerDisplayCommands(
  register: (command: string, handler: CommandHandler) => void,
  logger: Logger
): void {
  // display:brightness — set screen brightness (Linux only)
  register('display:brightness', async (args) => {
    if (getPlatform() !== 'linux') {
      return { error: 'Not supported on this platform' };
    }

    const level = typeof args?.level === 'number' ? args.level : NaN;
    if (isNaN(level) || level < 0 || level > 100) {
      return { error: 'Invalid brightness level, must be 0-100' };
    }

    const brightness = (level / 100).toFixed(2);

    logger.info(`Setting brightness to ${level}%`);

    try {
      const display = await getConnectedDisplay();
      await execFilePromise('xrandr', ['--output', display, '--brightness', brightness]);
      return { level };
    } catch (err) {
      logger.error('Brightness command failed', err instanceof Error ? err.message : String(err));
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  // display:power — control display power via CEC (Linux only)
  register('display:power', async (args) => {
    if (getPlatform() !== 'linux') {
      return { error: 'Not supported on this platform' };
    }

    const state = args?.state as string | undefined;
    if (!state || !['on', 'off', 'standby'].includes(state)) {
      return { error: 'Invalid state, must be on | off | standby' };
    }

    const cecCommands: Record<string, string> = {
      on: 'on 0',
      off: 'standby 0',
      standby: 'standby 0',
    };

    const cecCmd = cecCommands[state];

    logger.info(`Setting display power to ${state}`);

    try {
      // Use execFile with bash -c to pipe safely (cecCmd is from allowlist, not user input)
      await execFilePromise('bash', ['-c', `echo '${cecCmd}' | cec-client -s -d 1`]);
      return { state };
    } catch (err) {
      logger.error('Display power command failed', err instanceof Error ? err.message : String(err));
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  // display:rotate — rotate display output (Linux only)
  register('display:rotate', async (args) => {
    if (getPlatform() !== 'linux') {
      return { error: 'Not supported on this platform' };
    }

    const rotation = args?.rotation as string | undefined;
    if (!rotation || !['normal', 'left', 'right', 'inverted'].includes(rotation)) {
      return { error: 'Invalid rotation, must be normal | left | right | inverted' };
    }

    logger.info(`Setting display rotation to ${rotation}`);

    try {
      const display = await getConnectedDisplay();
      await execFilePromise('xrandr', ['--output', display, '--rotate', rotation]);
      return { rotation };
    } catch (err) {
      logger.error('Display rotate command failed', err instanceof Error ? err.message : String(err));
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  // display:volume — set audio volume (Linux only)
  register('display:volume', async (args) => {
    if (getPlatform() !== 'linux') {
      return { error: 'Not supported on this platform' };
    }

    const level = typeof args?.level === 'number' ? args.level : NaN;
    if (isNaN(level) || level < 0 || level > 100) {
      return { error: 'Invalid volume level, must be 0-100' };
    }

    logger.info(`Setting volume to ${level}%`);

    try {
      await execFilePromise('amixer', ['set', 'Master', `${level}%`]);
      return { level };
    } catch (err) {
      logger.error('Volume command failed', err instanceof Error ? err.message : String(err));
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  // display:info — query display information (Linux with fallback)
  register('display:info', async () => {
    if (getPlatform() !== 'linux') {
      return { raw: 'Not supported on this platform' };
    }

    logger.info('Querying display info');

    try {
      const stdout = await execFilePromise('xrandr', ['--query']);
      return { raw: stdout };
    } catch (err) {
      logger.error('Display info command failed', err instanceof Error ? err.message : String(err));
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });
}
