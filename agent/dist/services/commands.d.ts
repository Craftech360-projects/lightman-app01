import type { CommandHandler, WsMessage } from '../lib/types.js';
import type { WsClient } from './websocket.js';
import type { Logger } from '../lib/logger.js';
export declare class CommandExecutor {
    private registry;
    private wsClient;
    private logger;
    constructor(wsClient: WsClient, logger: Logger);
    register(command: string, handler: CommandHandler): void;
    getRegisteredCommands(): string[];
    /**
     * Handle an incoming command message from the server.
     * Lifecycle: validate → ack → execute → result
     */
    handleCommand(msg: WsMessage): Promise<void>;
    private sendResult;
}
