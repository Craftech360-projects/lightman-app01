import { z } from 'zod';
import type { CommandHandler } from '../lib/types.js';
import type { Logger } from '../lib/logger.js';
import {
  CdpSession,
  fetchCdpTargets,
  pickPageTarget,
  validateCdpWsUrl,
  DEFAULT_CDP_PORT,
} from '../lib/cdp.js';

const ScreenshotArgsSchema = z.object({
  serverUrl: z.string().url().optional(),
  deviceId: z.string().uuid().optional(),
  apiKey: z.string().min(1).optional(),
  quality: z.number().int().min(1).max(100).optional(),
  cdpPort: z.number().int().min(1).max(65535).optional(),
});

export function registerScreenshotCommands(
  register: (command: string, handler: CommandHandler) => void,
  logger: Logger,
  defaultServerUrl?: string,
  defaultDeviceId?: string,
  defaultApiKey?: string
): void {
  register('kiosk:screenshot', async (args) => {
    const parsed = ScreenshotArgsSchema.safeParse(args ?? {});
    if (!parsed.success) {
      throw new Error(
        `Invalid screenshot args: ${parsed.error.issues.map((i) => i.message).join(', ')}`
      );
    }

    const serverUrl = parsed.data.serverUrl ?? defaultServerUrl;
    const deviceId = parsed.data.deviceId ?? defaultDeviceId;
    const apiKey = parsed.data.apiKey ?? defaultApiKey;
    const quality = parsed.data.quality ?? 75;
    const cdpPort = parsed.data.cdpPort ?? DEFAULT_CDP_PORT;

    logger.info(`Capturing screenshot via CDP on port ${cdpPort}`);

    // Step 1: Get the page's debugger WebSocket URL
    const targets = await fetchCdpTargets(cdpPort);
    const page = pickPageTarget(targets);
    if (!page) {
      throw new Error(
        'No Chrome page found via CDP. Is Chrome running with --remote-debugging-port?'
      );
    }

    // Step 2: Validate and capture via CDP WebSocket
    validateCdpWsUrl(page.webSocketDebuggerUrl, cdpPort);
    const buffer = await captureViaCdp(page.webSocketDebuggerUrl, cdpPort, quality);
    logger.info(`Screenshot captured: ${buffer.length} bytes`);

    // Step 3: Upload if server info provided
    if (serverUrl && deviceId && apiKey) {
      try {
        const uploaded = await uploadScreenshot(
          buffer,
          serverUrl,
          deviceId,
          apiKey,
          logger
        );
        return { captured: true, size: buffer.length, uploaded };
      } catch (uploadErr) {
        const errMsg =
          uploadErr instanceof Error ? uploadErr.message : String(uploadErr);
        logger.error('Screenshot upload failed:', errMsg);
        return {
          captured: true,
          size: buffer.length,
          uploaded: false,
          error: errMsg,
        };
      }
    }

    return { captured: true, size: buffer.length, uploaded: false };
  });
}

/**
 * Connect to a CDP page via WebSocket and capture a screenshot.
 * Returns the raw JPEG buffer.
 */
async function captureViaCdp(
  wsUrl: string,
  port: number,
  quality: number
): Promise<Buffer> {
  const session = await CdpSession.connect(wsUrl, port);
  try {
    const result = await session.send('Page.captureScreenshot', { format: 'jpeg', quality });
    const data = result.data as string | undefined;
    if (!data) {
      throw new Error('CDP returned no screenshot data');
    }
    return Buffer.from(data, 'base64');
  } finally {
    session.close();
  }
}

/**
 * Upload screenshot to server via multipart/form-data.
 */
async function uploadScreenshot(
  buffer: Buffer,
  serverUrl: string,
  deviceId: string,
  apiKey: string,
  logger: Logger
): Promise<boolean> {
  const endpoint = `/api/devices/${deviceId}/screenshot`;
  const url = `${serverUrl}${endpoint}`;
  const filename = `screenshot-${Date.now()}.jpg`;

  logger.info(`Uploading screenshot to ${url}`);

  const blob = new Blob([buffer], { type: 'image/jpeg' });
  const formData = new FormData();
  formData.append('screenshot', blob, filename);

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'x-api-key': apiKey },
    body: formData,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Upload failed: HTTP ${response.status} ${body}`);
  }

  logger.info('Screenshot uploaded successfully');
  return true;
}
