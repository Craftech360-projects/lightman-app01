import type { LogEntry } from './types.js';
type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export declare class Logger {
    private level;
    private logFile;
    private listeners;
    private writesSinceRotateCheck;
    constructor(level?: LogLevel, logFile?: string);
    onLog(fn: (entry: LogEntry) => void): void;
    setLevel(level: LogLevel): void;
    debug(message: string, ...args: unknown[]): void;
    info(message: string, ...args: unknown[]): void;
    warn(message: string, ...args: unknown[]): void;
    error(message: string, ...args: unknown[]): void;
    private log;
    private rotateIfNeeded;
}
export {};
