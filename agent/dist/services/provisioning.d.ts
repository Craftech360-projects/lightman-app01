import type { AgentConfig, Identity } from '../lib/types.js';
import type { Logger } from '../lib/logger.js';
interface ProvisionResult {
    identity: Identity;
    fromCache: boolean;
}
/**
 * Provision the agent: check for cached identity, otherwise call CMS provisioning endpoints.
 * If pairing is required, polls until admin approves (with timeout).
 */
export declare function provision(config: AgentConfig, logger: Logger): Promise<ProvisionResult>;
export {};
