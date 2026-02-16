import type { CommandHandler, KioskStatus } from '../lib/types.js';
import type { KioskManager } from '../services/kiosk.js';
import type { Logger } from '../lib/logger.js';

function isValidKioskUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function registerKioskCommands(
  register: (command: string, handler: CommandHandler) => void,
  kioskManager: KioskManager,
  logger: Logger
): void {
  register('kiosk:launch', async (args) => {
    const url = args?.url as string | undefined;
    if (url && !isValidKioskUrl(url)) {
      throw new Error('kiosk:launch requires a valid http/https URL');
    }
    logger.info(`kiosk:launch${url ? ` → ${url}` : ' (default URL)'}`);
    const status: KioskStatus = await kioskManager.launch(url);
    return status as unknown as Record<string, unknown>;
  });

  register('kiosk:kill', async () => {
    logger.info('kiosk:kill');
    await kioskManager.kill();
    return { killed: true };
  });

  register('kiosk:navigate', async (args) => {
    const url = args?.url as string | undefined;
    if (!url) {
      throw new Error('kiosk:navigate requires args.url');
    }
    if (!isValidKioskUrl(url)) {
      throw new Error('kiosk:navigate requires a valid http/https URL');
    }
    logger.info(`kiosk:navigate → ${url}`);
    await kioskManager.navigate(url);
    return { navigated: true, url };
  });

  register('kiosk:restart', async () => {
    logger.info('kiosk:restart');
    const status: KioskStatus = await kioskManager.restart();
    return status as unknown as Record<string, unknown>;
  });

  register('kiosk:status', async () => {
    const status: KioskStatus = kioskManager.getStatus();
    return status as unknown as Record<string, unknown>;
  });
}
