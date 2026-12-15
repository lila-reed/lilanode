import { readFile } from 'node:fs/promises';
import { createChatClient } from './chat.js';
import type { ChatClient } from './chat.js';
import { LLM_CONSTANTS } from './constants.js';
import type { ChatCompletionRequest } from './completions/chat.js';
import type { ChatCompletion } from './completions/chat.js';
import type { ResponsesRequest } from './responses/chat.js';
import type { Responses } from './responses/chat.js';
import type { AnthropicRequest } from './anthropic/chat.js';
import type { AnthropicChat } from './anthropic/chat.js';

/** 可由配置文件创建的客户端协议。 */
type LLMProtocol = keyof typeof LLM_CONSTANTS.provider;

/** 一个协议的完整接口地址；空字符串表示此服务商不支持该协议。 */
interface LLMClientUrls {
  /** OpenAI Chat Completions 兼容接口地址。 */
  completions: string;
  /** OpenAI Responses 兼容接口地址。 */
  responses: string;
  /** Anthropic Messages 兼容接口地址。 */
  anthropic: string;
}

/** 一个协议的请求头及协议原生默认参数。 */
interface LLMProtocolConfig<TRequest extends object> {
  /** 附加到该协议 HTTP 请求中的请求头。 */
  headers?: Record<string, string>;
  /** 作为该协议请求体默认值的参数。 */
  default_request?: Partial<TRequest>;
  /** Anthropic Messages API 的版本请求头。 */
  anthropic_version?: string;
  /** 覆盖认证请求头名称，例如 Kimi Messages API 的 Authorization。 */
  api_key_header?: string;
  /** 认证密钥前缀，例如 Bearer 空格。 */
  api_key_prefix?: string;
}

/** 可序列化的服务商配置结构；该文件不存放 API Key 本身。 */
interface LLMProviderDefinition {
  /** 配置项的稳定标识。 */
  id: string;
  /** 展示用的服务商名称。 */
  name: string;
  /** 服务商 API 的基础地址。 */
  base_url: string;
  /** 编辑用户连接时的缺省模型，允许管理员指定其他模型。 */
  default_model: string;
  /** 各种协议的完整 API 地址；不支持的协议填空字符串。 */
  client_urls: LLMClientUrls;
  /** 各种协议各自的请求头和默认请求参数。 */
  client_config: {
    /** Chat Completions 协议配置。 */
    completions: LLMProtocolConfig<ChatCompletionRequest>;
    /** Responses 协议配置。 */
    responses: LLMProtocolConfig<ResponsesRequest>;
    /** Anthropic Messages 协议配置。 */
    anthropic: LLMProtocolConfig<AnthropicRequest>;
  };
}

/** 已校验的单个服务商配置；负责将配置映射为实际客户端实例。 */
class LLMProviderConfig {
  /** 目录只定义服务端地址和缺省参数，不限制管理员维护的模型名称。 */
  constructor(readonly definition: LLMProviderDefinition) {
    if (!definition.id?.trim() || definition.id.startsWith('codex:')) throw new Error('无效的服务商标识，codex: 为订阅保留前缀');
    if (!definition.default_model?.trim()) throw new Error('缺少服务商默认模型');
  }

  /** 服务商配置的稳定标识。 */
  get id(): string { return this.definition.id; }

  /** 根据协议和模型创建对应的原生客户端。 */
  createClient(protocol: 'completions', model: string, apiKey: string, fetcher?: typeof fetch): ChatCompletion;
  createClient(protocol: 'responses', model: string, apiKey: string, fetcher?: typeof fetch): Responses;
  createClient(protocol: 'anthropic', model: string, apiKey: string, fetcher?: typeof fetch): AnthropicChat;
  createClient(protocol: LLMProtocol, model: string, apiKey: string, fetcher?: typeof fetch): ChatClient;
  createClient(protocol: LLMProtocol, model: string, apiKey: string, fetcher?: typeof fetch): ChatClient {
    const url = this.definition.client_urls[protocol];
    if (!url) throw new Error(`服务商 ${this.id} 未配置 ${protocol} 协议 URL`);
    if (!this.definition.base_url) throw new Error(`服务商 ${this.id} 未配置 base_url`);
    if (!apiKey.trim() || !model.trim()) throw new Error('创建模型客户端需要模型和凭据');

    const shared = {
      baseUrl: this.definition.base_url,
      apiKey,
      model,
      headers: this.definition.client_config[protocol].headers,
      fetch: fetcher,
    };

    switch (protocol) {
      case 'completions':
        return createChatClient({
          ...shared,
          provider: LLM_CONSTANTS.provider.completions,
          chatUrl: url,
          defaultRequest: this.definition.client_config.completions.default_request,
        });
      case 'responses':
        return createChatClient({
          ...shared,
          provider: LLM_CONSTANTS.provider.responses,
          responsesUrl: url,
          defaultRequest: this.definition.client_config.responses.default_request,
        });
      case 'anthropic':
        return createChatClient({
          ...shared,
          provider: LLM_CONSTANTS.provider.anthropic,
          messagesUrl: url,
          anthropicVersion: this.definition.client_config.anthropic.anthropic_version,
          apiKeyHeader: this.definition.client_config.anthropic.api_key_header,
          apiKeyPrefix: this.definition.client_config.anthropic.api_key_prefix,
          defaultRequest: this.definition.client_config.anthropic.default_request,
        });
    }
  }
}

/** 载入 llms.json，并按服务商 ID 提供配置查询和客户端创建能力。 */
class LLMConfig {
  private readonly providersById: Map<string, LLMProviderConfig>;

  /** 创建配置目录并检查重复 ID。 */
  constructor(providers: LLMProviderDefinition[]) {
    this.providersById = new Map();
    for (const provider of providers) {
      if (this.providersById.has(provider.id)) throw new Error(`llms.json 中存在重复的 id：${provider.id}`);
      this.providersById.set(provider.id, new LLMProviderConfig(provider));
    }
  }

  /** 读取默认的 server/config/llms.json 文件。 */
  static async load(url: URL = new URL('../../config/llms.json', import.meta.url)): Promise<LLMConfig> {
    const raw: unknown = JSON.parse(await readFile(url, 'utf8'));
    if (!Array.isArray(raw)) throw new TypeError('llms.json 顶层必须是服务商配置数组');
    return new LLMConfig(raw as LLMProviderDefinition[]);
  }

  /** 查询服务商；找不到时抛出带 ID 的错误。 */
  getProvider(id: string): LLMProviderConfig {
    const provider = this.providersById.get(id);
    if (!provider) throw new Error(`llms.json 未配置服务商：${id}`);
    return provider;
  }

  /** 按配置顺序列出供应商。 */
  listProviders(): LLMProviderConfig[] {
    return [...this.providersById.values()];
  }

  /** 直接按服务商 ID、协议和模型创建客户端。 */
  createClient(id: string, protocol: 'completions', model: string, apiKey: string): ChatCompletion;
  createClient(id: string, protocol: 'responses', model: string, apiKey: string): Responses;
  createClient(id: string, protocol: 'anthropic', model: string, apiKey: string): AnthropicChat;
  createClient(id: string, protocol: LLMProtocol, model: string, apiKey: string): ChatClient;
  createClient(id: string, protocol: LLMProtocol, model: string, apiKey: string): ChatClient {
    return this.getProvider(id).createClient(protocol, model, apiKey);
  }
}

export { LLMConfig, LLMProviderConfig };
export type { LLMProtocol, LLMClientUrls, LLMProtocolConfig, LLMProviderDefinition };
