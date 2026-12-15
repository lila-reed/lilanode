import { AnthropicChat } from './anthropic/chat.js';
import type { AnthropicConfig } from './anthropic/chat.js';
import { ChatCompletion } from './completions/chat.js';
import type { ChatCompletionConfig } from './completions/chat.js';
import { ChatClient, registerChatClientFactory } from './client.js';
import type { UnifiedMessage } from './client.js';
import { LLM_CONSTANTS } from './constants.js';
import { Responses } from './responses/chat.js';
import type { ResponsesConfig } from './responses/chat.js';

/** Chat Completions 专属配置与公共连接配置的组合。 */
type ChatCompletionsClientConfig = { provider: typeof LLM_CONSTANTS.provider.completions } & ChatCompletionConfig;
/** Responses API 专属配置与公共连接配置的组合。 */
type ResponsesClientConfig = { provider: typeof LLM_CONSTANTS.provider.responses } & ResponsesConfig;
/** Anthropic Messages API 专属配置与公共连接配置的组合。 */
type AnthropicClientConfig = { provider: typeof LLM_CONSTANTS.provider.anthropic } & AnthropicConfig;

/** 按协议区分配置，同时允许每种客户端声明自己的专属字段。 */
type ChatClientConfig = ChatCompletionsClientConfig | ResponsesClientConfig | AnthropicClientConfig;

/** 根据 provider 创建客户端；各重载保留对应协议客户端的完整 API。 */
function createChatClient(config: ChatCompletionsClientConfig): ChatCompletion;
function createChatClient(config: ResponsesClientConfig): Responses;
function createChatClient(config: AnthropicClientConfig): AnthropicChat;
function createChatClient(config: ChatClientConfig): ChatClient;
function createChatClient(config: ChatClientConfig): ChatClient {
  switch (config.provider) {
    case LLM_CONSTANTS.provider.completions: {
      const { provider: _provider, ...clientConfig } = config;
      return new ChatCompletion(clientConfig);
    }
    case LLM_CONSTANTS.provider.responses: {
      const { provider: _provider, ...clientConfig } = config;
      return new Responses(clientConfig);
    }
    case LLM_CONSTANTS.provider.anthropic: {
      const { provider: _provider, ...clientConfig } = config;
      return new AnthropicChat(clientConfig);
    }
  }
}

registerChatClientFactory(createChatClient);

export { ChatClient, LLM_CONSTANTS, createChatClient };
export type { ChatProvider, UnifiedMessage, UnifiedOptions, UnifiedRole, SharedChatConfig } from './client.js';
export type { ChatClientConfig };
export type { ChatCompletionConfig, ResponsesConfig, AnthropicConfig };
export type { UnifiedMessage as ChatMessage };
