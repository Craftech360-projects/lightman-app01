import type { Identity } from './types.js';
export declare function readIdentity(filePath: string): Identity | null;
export declare function writeIdentity(filePath: string, identity: Identity): void;
