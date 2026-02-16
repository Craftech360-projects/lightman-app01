import { appendFileSync, existsSync, mkdirSync } from 'fs';
import { dirname } from 'path';
const LEVEL_ORDER = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
};
const LEVEL_LABELS = {
    debug: 'DEBUG',
    info: 'INFO ',
    warn: 'WARN ',
    error: 'ERROR',
};
export class Logger {
    level;
    logFile;
    constructor(level = 'info', logFile) {
        this.level = level;
        this.logFile = logFile || null;
        if (this.logFile) {
            const dir = dirname(this.logFile);
            if (!existsSync(dir)) {
                mkdirSync(dir, { recursive: true });
            }
        }
    }
    debug(message, ...args) {
        this.log('debug', message, ...args);
    }
    info(message, ...args) {
        this.log('info', message, ...args);
    }
    warn(message, ...args) {
        this.log('warn', message, ...args);
    }
    error(message, ...args) {
        this.log('error', message, ...args);
    }
    log(level, message, ...args) {
        if (LEVEL_ORDER[level] < LEVEL_ORDER[this.level]) {
            return;
        }
        const timestamp = new Date().toISOString();
        const label = LEVEL_LABELS[level];
        const formatted = `[${timestamp}] [${label}] ${message}`;
        // Console output
        if (level === 'error') {
            console.error(formatted, ...args);
        }
        else if (level === 'warn') {
            console.warn(formatted, ...args);
        }
        else {
            console.log(formatted, ...args);
        }
        // File output
        if (this.logFile) {
            try {
                const extra = args.length > 0 ? ' ' + args.map(a => JSON.stringify(a)).join(' ') : '';
                appendFileSync(this.logFile, formatted + extra + '\n');
            }
            catch {
                // Silently fail file writes to avoid recursive errors
            }
        }
    }
}
//# sourceMappingURL=logger.js.map