import { z } from 'zod';
import type { Logger } from '../lib/logger.js';
import type { Updater } from '../services/updater.js';
import type { WsClient } from '../services/websocket.js';
import type { CommandHandler, Identity } from '../lib/types.js';

type RegisterFn = (name: string, handler: CommandHandler) => void;

// --- Zod Schemas ---
const UpdateArgsSchema = z.object({
  url: z.string().min(1),
  version: z.string().min(1),
  checksum: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid checksum format (expected SHA256 hex)'),
});

/**
 * Resolve a download URL that may be relative (e.g. /api/agent/download/xxx)
 * or absolute (http://...) against the agent's configured serverUrl.
 * Mirrors the pattern used in AutoUpdater.check().
 */
function resolveDownloadUrl(url: string, serverUrl: string): string {
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  // Relative path — prepend the agent's server URL
  return `${serverUrl.replace(/\/+$/, '')}${url}`;
}

export function registerUpdateCommands(
  register: RegisterFn,
  updater: Updater,
  wsClient: WsClient,
  logger: Logger,
  serverUrl: string,
  identity?: Identity
): void {
  /**
   * agent:update — Download, verify, install an update, then restart.
   * Args: { url: string (absolute or relative), version: string, checksum: string }
   */
  register('agent:update', async (args) => {
    const parsed = UpdateArgsSchema.safeParse(args ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues;
      const checksumIssue = issues.find((i) => i.path.includes('checksum'));
      if (checksumIssue) {
        throw new Error('Invalid checksum format (expected SHA256 hex)');
      }
      throw new Error('Missing required args: url, version, checksum');
    }

    const { version, checksum } = parsed.data;
    const url = resolveDownloadUrl(parsed.data.url, serverUrl);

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
      const downloadHeaders: Record<string, string> = {};
      if (identity?.apiKey) {
        downloadHeaders['Authorization'] = `Bearer ${identity.apiKey}`;
      }
      const filePath = await updater.download(url, downloadHeaders);

      sendStatus('verifying');
      const valid = await updater.verify(filePath, checksum);
      if (!valid) {
        sendStatus('error', { error: 'Checksum verification failed' });
        throw new Error('Checksum verification failed');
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
      updater.resetStatus();
      sendStatus('error', { error: message });
      logger.error(`Update failed: ${message}`);
      throw new Error(`Update failed: ${message}`);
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
      throw new Error(`Rollback failed: ${message}`);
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
