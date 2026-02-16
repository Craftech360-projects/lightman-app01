import { exec } from 'child_process';
import type { CommandHandler } from '../lib/types.js';
import { getPlatform } from '../lib/platform.js';
import type { Logger } from '../lib/logger.js';

let pendingShutdown: ReturnType<typeof setTimeout> | null = null;

function execCommand(cmd: string, logger: Logger): void {
  exec(cmd, (err, stdout, stderr) => {
    if (err) {
      logger.error(`Exec failed: ${cmd}`, err.message);
    }
    if (stderr) {
      logger.warn(`Exec stderr: ${cmd}`, stderr);
    }
    if (stdout) {
      logger.debug(`Exec stdout: ${cmd}`, stdout);
    }
  });
}

function getShutdownCommand(): string {
  const platform = getPlatform();
  switch (platform) {
    case 'windows':
      return 'shutdown /s /t 0';
    case 'darwin':
    case 'linux':
    default:
      return 'shutdown -h now';
  }
}

function getRebootCommand(): string {
  const platform = getPlatform();
  switch (platform) {
    case 'windows':
      return 'shutdown /r /t 0';
    case 'darwin':
    case 'linux':
    default:
      return 'shutdown -r now';
  }
}

function getSuspendCommand(): string {
  const platform = getPlatform();
  switch (platform) {
    case 'linux':
      return 'systemctl suspend';
    case 'windows':
      return 'rundll32.exe powrprof.dll,SetSuspendState 0,1,0';
    case 'darwin':
      return 'pmset sleepnow';
    default:
      return 'systemctl suspend';
  }
}

export function registerPowerCommands(
  register: (command: string, handler: CommandHandler) => void,
  logger: Logger
): void {
  // system:shutdown — graceful shutdown with 5s delay
  register('system:shutdown', async () => {
    const cmd = getShutdownCommand();
    logger.info(`Scheduling shutdown in 5000ms: ${cmd}`);

    setTimeout(() => {
      try {
        execCommand(cmd, logger);
      } catch (err) {
        logger.error('Shutdown exec error', err instanceof Error ? err.message : String(err));
      }
    }, 5000);

    return { delayed: true, delayMs: 5000 };
  });

  // system:reboot — graceful reboot with 5s delay
  register('system:reboot', async () => {
    const cmd = getRebootCommand();
    logger.info(`Scheduling reboot in 5000ms: ${cmd}`);

    setTimeout(() => {
      try {
        execCommand(cmd, logger);
      } catch (err) {
        logger.error('Reboot exec error', err instanceof Error ? err.message : String(err));
      }
    }, 5000);

    return { delayed: true, delayMs: 5000 };
  });

  // system:suspend — immediate suspend
  register('system:suspend', async () => {
    const cmd = getSuspendCommand();
    logger.info(`Executing suspend: ${cmd}`);

    try {
      execCommand(cmd, logger);
    } catch (err) {
      logger.error('Suspend exec error', err instanceof Error ? err.message : String(err));
    }

    return { suspended: true };
  });

  // system:shutdown-delayed — shutdown after configurable delay (5s to 24h)
  register('system:shutdown-delayed', async (args) => {
    const rawDelay = typeof args?.delayMs === 'number' ? args.delayMs : 60000;
    if (!Number.isFinite(rawDelay)) {
      return { error: 'Invalid delayMs value' };
    }
    const delayMs = Math.max(5000, Math.min(rawDelay, 86_400_000));
    const cmd = getShutdownCommand();

    logger.info(`Scheduling delayed shutdown in ${delayMs}ms: ${cmd}`);

    // Clear any existing pending shutdown
    if (pendingShutdown !== null) {
      clearTimeout(pendingShutdown);
      logger.info('Cleared previous pending shutdown');
    }

    pendingShutdown = setTimeout(() => {
      try {
        execCommand(cmd, logger);
      } catch (err) {
        logger.error('Delayed shutdown exec error', err instanceof Error ? err.message : String(err));
      }
      pendingShutdown = null;
    }, delayMs);

    return { delayed: true, delayMs };
  });

  // system:cancel-shutdown — cancel a pending delayed shutdown
  register('system:cancel-shutdown', async () => {
    if (pendingShutdown !== null) {
      clearTimeout(pendingShutdown);
      pendingShutdown = null;
      logger.info('Pending shutdown cancelled');
      return { cancelled: true };
    }

    logger.info('No pending shutdown to cancel');
    return { cancelled: false, reason: 'no pending shutdown' };
  });
}
