import type { HealthReport } from '../lib/types.js';
import type { WsClient } from './websocket.js';
import type { Logger } from '../lib/logger.js';
export declare class HealthMonitor {
    private wsClient;
    private logger;
    private intervalMs;
    private timer;
    private agentVersion;
    private serverUrl;
    constructor(wsClient: WsClient, logger: Logger, intervalMs: number, serverUrl?: string);
    start(): void;
    stop(): void;
    collect(): Promise<HealthReport>;
    private tcpPing;
    private collectAndSend;
}
