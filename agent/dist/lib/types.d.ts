export interface AgentConfig {
    serverUrl: string;
    deviceSlug: string;
    healthIntervalMs: number;
    logLevel: 'debug' | 'info' | 'warn' | 'error';
    logFile: string;
    identityFile: string;
}
export interface Identity {
    deviceId: string;
    apiKey: string;
}
export interface WsMessage {
    type: string;
    payload?: Record<string, unknown>;
    timestamp: number;
}
export interface HealthReport {
    cpuUsage: number;
    memTotal: number;
    memUsed: number;
    memPercent: number;
    diskTotal: number;
    diskUsed: number;
    diskPercent: number;
    cpuTemp: number | null;
    uptime: number;
    agentVersion: string;
}
export interface CommandRequest {
    id: string;
    command: string;
    args?: Record<string, unknown>;
    timeout?: number;
}
export interface CommandResult {
    id: string;
    command: string;
    success: boolean;
    data?: Record<string, unknown>;
    error?: string;
    durationMs: number;
}
export type CommandHandler = (args?: Record<string, unknown>) => Promise<Record<string, unknown> | void>;
