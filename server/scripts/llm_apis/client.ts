import type { ChatClientConfig } from './chat.js';
import type { AnthropicChat } from './anthropic/chat.js';
import type { ChatCompletion } from './completions/chat.js';
import { LLM_CONSTANTS } from './constants.js';
import type { Responses } from './responses/chat.js';

/** 支持的服务商协议标识。 */
type ChatProvider = typeof LLM_CONSTANTS.provider[keyof typeof LLM_CONSTANTS.provider];
/** 统一消息格式支持的角色；协议专属角色仍由对应客户端类型定义。 */
type UnifiedRole = typeof LLM_CONSTANTS.role.system | typeof LLM_CONSTANTS.role.developer | typeof LLM_CONSTANTS.role.user | typeof LLM_CONSTANTS.role.assistant;

/** 供公共 `complete` 重载使用的纯文本消息。 */
interface UnifiedMessage {
  /** 消息发送者；system 与 developer 内容会按客户端协议转换。 */
  role: UnifiedRole;
  /** 消息正文。 */
  content: string;
}

/** 三种客户端都能接受的生成选项；子类负责映射到原生字段。 */
interface UnifiedOptions {
  /** 本次请求覆盖配置中的默认模型。 */
  model?: string;
  /** 输出词元上限；各协议映射到各自字段名。 */
  maxOutputTokens?: number;
  /** 采样温度。 */
  temperature?: number;
  /** 核采样阈值；客户端按各自协议映射或忽略。 */
  topP?: number;
}

/** 所有协议客户端共用的连接设置。 */
interface SharedChatConfig {
  /** API 基础地址；具体路径由子类根据协议补全。 */
  baseUrl?: string;
  /** 默认模型名称。 */
  model?: string;
  /** 由服务端为当前请求提供的密钥。 */
  apiKey?: string;
  /** 合并到协议默认请求头中的额外请求头。 */
  headers?: Record<string, string>;
  /** 可替换全局 fetch 的实现，便于接入运行时或测试替身。 */
  fetch?: typeof fetch;
}

/** 接收联合配置并创建相应协议客户端的工厂函数类型。 */
type ChatClientFactory = (config: ChatClientConfig) => ChatClient;
/** 工厂模块注册的具体客户端构造函数。 */
let chatClientFactory: ChatClientFactory | undefined;

/** 注册具体客户端构造器，供基类静态工厂方法调用。 */
function registerChatClientFactory(factory: ChatClientFactory): void {
  chatClientFactory = factory;
}

/**
 * LLM 客户端基类：集中处理连接、鉴权和 JSON 请求，并定义统一文本生成契约。
 * TConfig 是当前子类的配置类型，保留各协议独有字段的静态类型。
 */
abstract class ChatClient<TConfig extends SharedChatConfig = SharedChatConfig> {
  /** 保存当前子类的配置，供共享传输逻辑及协议实现共同使用。 */
  protected constructor(protected readonly config: TConfig) {}

  /** 根据 provider 创建对应的具体客户端；字面量 provider 会保留具体返回类型。 */
  static create(config: Extract<ChatClientConfig, { provider: typeof LLM_CONSTANTS.provider.completions }>): ChatCompletion;
  static create(config: Extract<ChatClientConfig, { provider: typeof LLM_CONSTANTS.provider.responses }>): Responses;
  static create(config: Extract<ChatClientConfig, { provider: typeof LLM_CONSTANTS.provider.anthropic }>): AnthropicChat;
  static create(config: ChatClientConfig): ChatClient {
    if (!chatClientFactory) throw new Error(LLM_CONSTANTS.error.factoryNotRegistered);
    return chatClientFactory(config);
  }

  /** 公共文本生成入口；子类通过重载同时支持统一格式和原生参数。 */
  abstract complete(messages: UnifiedMessage[], options?: UnifiedOptions): Promise<string>;

  /** 优先使用完整 URL，否则将基础地址与协议路径拼接。 */
  protected endpointUrl(overrideUrl: string | undefined, baseUrl: string | undefined, suffix: string): string {
    if (overrideUrl !== undefined) {
      if (!overrideUrl.trim()) throw new Error('Configured endpoint URL must not be empty');
      return overrideUrl;
    }
    if (!baseUrl?.trim()) throw new Error('A full endpoint URL or baseUrl is required');
    return `${baseUrl.replace(/\/+$/, '')}${suffix}`;
  }

  /** 仅使用显式凭据，禁止回退到宿主环境。 */
  protected resolveApiKey(): string {
    if (!this.config.apiKey?.trim()) throw new Error('API Key is required');
    return this.config.apiKey;
  }

  /** 发送 JSON POST 并统一处理 HTTP 错误和 JSON 响应解析。 */
  protected async postJson<TResponse>(
    url: string,
    headers: Record<string, string>,
    body: unknown,
    apiName: string,
  ): Promise<TResponse> {
    const response = await (this.config.fetch ?? fetch)(url, {
      method: LLM_CONSTANTS.http.post, redirect: 'error',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`${apiName} returned HTTP ${response.status}: request failed`);
    }
    return await response.json() as TResponse;
  }
}

export { ChatClient, registerChatClientFactory };
export type { ChatProvider, UnifiedRole, UnifiedMessage, UnifiedOptions, SharedChatConfig };
