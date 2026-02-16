import si from 'systeminformation';
import { readFileSync } from 'fs';
import { resolve } from 'path';
export class HealthMonitor {
    wsClient;
    logger;
    intervalMs;
    timer = null;
    agentVersion;
    constructor(wsClient, logger, intervalMs) {
        this.wsClient = wsClient;
        this.logger = logger;
        this.intervalMs = intervalMs;
        // Read version from package.json
        try {
            const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'));
            this.agentVersion = pkg.version || '0.0.0';
        }
        catch {
            this.agentVersion = '0.0.0';
        }
    }
    start() {
        this.logger.info(`Health monitor started (interval: ${this.intervalMs}ms)`);
        // Send initial report after a short delay
        setTimeout(() => {
            this.collectAndSend();
        }, 5_000);
        this.timer = setInterval(() => {
            this.collectAndSend();
        }, this.intervalMs);
    }
    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        this.logger.info('Health monitor stopped');
    }
    async collect() {
        const [cpu, mem, disk, temp] = await Promise.all([
            si.currentLoad(),
            si.mem(),
            si.fsSize(),
            si.cpuTemperature(),
        ]);
        // Use the first/main disk
        const mainDisk = disk[0] || { size: 0, used: 0, use: 0 };
        return {
            cpuUsage: Math.round(cpu.currentLoad * 100) / 100,
            memTotal: mem.total,
            memUsed: mem.used,
            memPercent: Math.round((mem.used / mem.total) * 10000) / 100,
            diskTotal: mainDisk.size,
            diskUsed: mainDisk.used,
            diskPercent: Math.round(mainDisk.use * 100) / 100,
            cpuTemp: temp.main !== null ? Math.round(temp.main * 10) / 10 : null,
            uptime: Math.round(process.uptime()),
            agentVersion: this.agentVersion,
        };
    }
    async collectAndSend() {
        try {
            const report = await this.collect();
            const msg = {
                type: 'agent:health',
                payload: report,
                timestamp: Date.now(),
            };
            this.wsClient.send(msg);
            this.logger.debug('Health report sent', {
                cpu: report.cpuUsage,
                mem: report.memPercent,
                disk: report.diskPercent,
            });
        }
        catch (err) {
            this.logger.error('Failed to collect health data:', err);
        }
    }
}
//# sourceMappingURL=health.js.map