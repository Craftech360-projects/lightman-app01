import { loadConfig } from './lib/config.js';
import { Logger } from './lib/logger.js';
import { provision } from './services/provisioning.js';
import { WsClient } from './services/websocket.js';
import { HealthMonitor } from './services/health.js';
import { CommandExecutor } from './services/commands.js';
async function main() {
    // 1. Load config
    const config = loadConfig();
    const logger = new Logger(config.logLevel, config.logFile);
    logger.info('LIGHTMAN Agent starting...');
    logger.info(`Server: ${config.serverUrl}`);
    logger.info(`Device slug: ${config.deviceSlug}`);
    // 2. Provision (get identity)
    let identity;
    try {
        const result = await provision(config, logger);
        identity = result.identity;
        logger.info(`Device ID: ${identity.deviceId} (${result.fromCache ? 'cached' : 'new'})`);
    }
    catch (err) {
        logger.error('Provisioning failed:', err);
        process.exit(1);
    }
    // 3. Create WebSocket client
    let commandExecutor;
    const wsClient = new WsClient({
        serverUrl: config.serverUrl,
        identity,
        logger,
        onMessage: (msg) => {
            handleServerMessage(msg, commandExecutor, logger);
        },
    });
    // 4. Start health monitor
    const healthMonitor = new HealthMonitor(wsClient, logger, config.healthIntervalMs);
    // 5. Create command executor and register built-in commands
    commandExecutor = new CommandExecutor(wsClient, logger);
    // Register built-in commands
    commandExecutor.register('ping', async () => {
        return { pong: true, timestamp: Date.now() };
    });
    commandExecutor.register('status', async () => {
        const health = await healthMonitor.collect();
        return {
            connected: wsClient.isConnected(),
            health,
        };
    });
    commandExecutor.register('restart-agent', async () => {
        logger.warn('Restart command received, exiting (systemd will restart)...');
        // Delay to allow result to be sent
        setTimeout(() => process.exit(0), 1000);
        return { restarting: true };
    });
    // 6. Connect and start
    wsClient.connect();
    healthMonitor.start();
    // Send registration message once connected
    const registerInterval = setInterval(() => {
        if (wsClient.isConnected()) {
            wsClient.send({
                type: 'agent:register',
                payload: { agentVersion: '1.0.0' },
                timestamp: Date.now(),
            });
            clearInterval(registerInterval);
        }
    }, 1000);
    // 7. Graceful shutdown
    const shutdown = (signal) => {
        logger.info(`${signal} received. Shutting down...`);
        clearInterval(registerInterval);
        healthMonitor.stop();
        wsClient.close();
        logger.info('Agent stopped.');
        process.exit(0);
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('unhandledRejection', (reason) => {
        logger.error('Unhandled rejection:', reason);
    });
    process.on('uncaughtException', (err) => {
        logger.error('Uncaught exception:', err);
        process.exit(1);
    });
    logger.info('LIGHTMAN Agent running.');
}
function handleServerMessage(msg, commandExecutor, logger) {
    switch (msg.type) {
        case 'connected':
            logger.info('Server acknowledged connection');
            break;
        case 'command':
            commandExecutor.handleCommand(msg);
            break;
        default:
            logger.debug(`Unknown message type: ${msg.type}`, msg);
    }
}
main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map