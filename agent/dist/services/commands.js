export class CommandExecutor {
    registry = new Map();
    wsClient;
    logger;
    constructor(wsClient, logger) {
        this.wsClient = wsClient;
        this.logger = logger;
    }
    register(command, handler) {
        this.registry.set(command, handler);
        this.logger.debug(`Command registered: ${command}`);
    }
    getRegisteredCommands() {
        return Array.from(this.registry.keys());
    }
    /**
     * Handle an incoming command message from the server.
     * Lifecycle: validate → ack → execute → result
     */
    async handleCommand(msg) {
        const request = msg.payload;
        if (!request || !request.id || !request.command) {
            this.logger.warn('Invalid command request:', msg);
            return;
        }
        this.logger.info(`Command received: ${request.command} (${request.id})`);
        // Check if command is registered
        const handler = this.registry.get(request.command);
        if (!handler) {
            this.sendResult({
                id: request.id,
                command: request.command,
                success: false,
                error: `Unknown command: ${request.command}`,
                durationMs: 0,
            });
            return;
        }
        // Send ack
        this.wsClient.send({
            type: 'agent:command_ack',
            payload: { id: request.id, command: request.command },
            timestamp: Date.now(),
        });
        // Execute with timeout
        const start = Date.now();
        const timeout = request.timeout || 30_000;
        let timeoutId;
        try {
            const data = await Promise.race([
                handler(request.args),
                new Promise((_, reject) => {
                    timeoutId = setTimeout(() => reject(new Error('Command timed out')), timeout);
                }),
            ]);
            clearTimeout(timeoutId);
            this.sendResult({
                id: request.id,
                command: request.command,
                success: true,
                data: data || {},
                durationMs: Date.now() - start,
            });
        }
        catch (err) {
            clearTimeout(timeoutId);
            this.sendResult({
                id: request.id,
                command: request.command,
                success: false,
                error: err instanceof Error ? err.message : String(err),
                durationMs: Date.now() - start,
            });
        }
    }
    sendResult(result) {
        this.logger.info(`Command result: ${result.command} (${result.id}) → ${result.success ? 'OK' : 'FAIL'} in ${result.durationMs}ms`);
        this.wsClient.send({
            type: 'agent:command_result',
            payload: result,
            timestamp: Date.now(),
        });
    }
}
//# sourceMappingURL=commands.js.map