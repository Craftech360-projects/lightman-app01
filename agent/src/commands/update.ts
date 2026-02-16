import type { Logger } from '../lib/logger.js';
import type { Updater } from '../services/updater.js';
import type { WsClient } from '../services/websocket.js';
import type { CommandHandler } from '../lib/types.js';

type RegisterFn = (name: string, handler: CommandHandler) => void;

export function registerUpdateCommands(
  register: RegisterFn,
  updater: Updater,
  wsClient: WsClient,
  logger: Logger
): void {
  /**
   * agent:update — Download, verify, install an update, then restart.
   * Args: { url: string, version: string, checksum: string }
   */
  register('agent:update', async (args) => {
    const url = args?.url as string | undefined;
    const version = args?.version as string | undefined;
    const checksum = args?.checksum as string | undefined;

    if (!url || !version || !checksum) {
      return { error: 'Missing required args: url, version, checksum' };
    }

    // Validate URL
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { error: 'Only http/https URLs are supported' };
      }
    } catch {
      return { error: 'Invalid URL' };
    }

    // Validate checksum format (SHA256 = 64 hex chars)
    if (!/^[a-f0-9]{64}$/i.test(checksum)) {
      return { error: 'Invalid checksum format (expected SHA256 hex)' };
    }

    // Send status update
    const sendStatus = (phase: string, detail?: Record<string, unknown>) => {
      wsClient.send({
        type: 'agent:update_status',
        payload: { phase, version, ...detail },
        timestamp: Date.now(),
      });
    };

    try {
      sendStatus('downloading');
      const filePath = await updater.download(url);

      sendStatus('verifying');
      const valid = await updater.verify(filePath, checksum);
      if (!valid) {
        sendStatus('error', { error: 'Checksum verification failed' });
        return { error: 'Checksum verification failed' };
      }

      sendStatus('installing');
      await updater.install(filePath, version);

      // Clean old downloads
      updater.cleanDownloads();

      sendStatus('restarting');
      logger.info(`Update to v${version} complete. Restarting...`);

      // Delay restart to allow result to be sent
      setTimeout(() => process.exit(0), 2000);

      return { success: true, version, restarting: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendStatus('error', { error: message });
      logger.error(`Update failed: ${message}`);
      return { error: message };
    }
  });

  /**
   * agent:rollback — Rollback to the previous backup version.
   */
  register('agent:rollback', async () => {
    try {
      await updater.rollback();
      logger.info('Rollback complete. Restarting...');

      // Delay restart to allow result to be sent
      setTimeout(() => process.exit(0), 2000);

      return { success: true, restarting: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error(`Rollback failed: ${message}`);
      return { error: message };
    }
  });

  /**
   * agent:update-status — Get current update status.
   */
  register('agent:update-status', async () => {
    const status = updater.getStatus();
    return { ...status } as Record<string, unknown>;
  });
}
