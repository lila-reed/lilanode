import { createChatClient } from '../../../llm_apis/chat.js';
import type { ChatClientConfig, UnifiedMessage } from '../../../llm_apis/chat.js';
import { LLM_CONSTANTS } from '../../../llm_apis/constants.js';

/** 兼容模型请求与原生 Agent 共用的消息角色。 */
const CHAT_ROLE = LLM_CONSTANTS.role;

interface ModelConnectionConfig {
  provider: ChatClientConfig['provider'];
  baseUrl: string;
  chatUrl?: string;
  responsesUrl?: string;
  messagesUrl?: string;
  model: string;
  apiKey?: string;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  temperature?: number;
  anthropicVersion?: string;
  apiKeyHeader?: string;
  apiKeyPrefix?: string;
  defaultRequest?: Record<string, unknown>;
  [key: string]: unknown;
}

/** 供 Mastra 脚本调用的兼容封装，通过公共工厂创建对应客户端。 */
async function chatCompletion(config: ModelConnectionConfig, messages: UnifiedMessage[]): Promise<string> {
  if (!config.provider) throw new Error('Mastra model provider is required');
  if (!config.baseUrl) throw new Error('Mastra model baseUrl is required');
  if (!config.model) throw new Error('Mastra model is required');
  if (!config.apiKey) throw new Error('Mastra model apiKey is required');
  if (config.temperature !== undefined && !Number.isFinite(config.temperature)) {
    throw new TypeError('Mastra model temperature must be a finite number');
  }
  const client = createChatClient({
    ...config,
  } as ChatClientConfig);
  return client.complete(messages, config.temperature === undefined ? undefined : { temperature: config.temperature });
}

class BaseToolConfig implements ModelConnectionConfig {
  [key: string]: unknown;
  baseUrl!: string;
  model!: string;
  apiKey!: string;
  provider!: ChatClientConfig['provider'];
  temperature?: number;
}

export { BaseToolConfig, CHAT_ROLE, chatCompletion };
export type { UnifiedMessage as ChatMessage, ModelConnectionConfig };
