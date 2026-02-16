import type { WsMessage, Identity } from '../lib/types.js';
import type { Logger } from '../lib/logger.js';
interface WsClientOptions {
    serverUrl: string;
    identity: Identity;
    logger: Logger;
    onMessage: (msg: WsMessage) => void;
}
export declare class WsClient {
    private ws;
    private serverUrl;
    private identity;
    private logger;
    private onMessage;
    private reconnectAttempts;
    private maxReconnectDelay;
    private baseDelay;
    private reconnectTimer;
    private closed;
    private messageQueue;
    constructor(options: WsClientOptions);
    connect(): void;
    send(msg: WsMessage): void;
    close(): void;
    isConnected(): boolean;
    /** Calculate delay with exponential backoff + jitter */
    getReconnectDelay(): number;
    private scheduleReconnect;
    private flushQueue;
}
export {};
