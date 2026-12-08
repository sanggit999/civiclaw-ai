import { LegalSearchEngine } from '../search/engine.js';
import { HybridLegalRetriever } from '../search/hybrid-retriever.js';
import { IContractPolicyProvider } from '../contract/policy-types.js';
import { IGapRecorder } from '../rag/types.js';
import { ISessionStore, IUserProfileStore, UserProfileConfig } from '../session/types.js';
import { ICacheStore, RagCacheConfig } from '../cache/types.js';

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const DEFAULT_MCP_SEARCH_LIMIT = 5;
export const MAX_MCP_SEARCH_LIMIT = 10;

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface McpTextContent {
  type: 'text';
  text: string;
}

export interface McpToolCallResult {
  content: McpTextContent[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}

export interface CivicLawMcpDependencies {
  searchEngine: LegalSearchEngine;
  hybridRetriever?: HybridLegalRetriever;
  policyProvider: IContractPolicyProvider;
  gapRecorder?: IGapRecorder;
  sessionStore?: ISessionStore;
  userProfileStore?: IUserProfileStore;
  userProfileConfig?: UserProfileConfig;
  cacheStore?: ICacheStore;
  cacheConfig?: RagCacheConfig;
  serverName?: string;
  serverVersion?: string;
}
