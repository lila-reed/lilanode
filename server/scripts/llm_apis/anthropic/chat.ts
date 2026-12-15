import { ChatClient } from '../client.js';
import type { SharedChatConfig, UnifiedMessage, UnifiedOptions } from '../client.js';
import { LLM_CONSTANTS } from '../constants.js';

/** Anthropic Messages API 支持的消息角色。 */
type AnthropicRole = typeof LLM_CONSTANTS.role.user | typeof LLM_CONSTANTS.role.assistant;

/** Anthropic 消息内容块；扩展字段用于容纳图像、工具等内容块。 */
interface AnthropicContentBlock {
  /** 内容块类型，例如 `text`、`tool_use` 或 `tool_result`。 */
  type: string;
  /** 文本内容。 */
  text?: string;
  /** 工具调用 ID，用于关联工具结果。 */
  id?: string;
  /** 工具名称。 */
  name?: string;
  /** 工具输入参数或工具执行结果。 */
  input?: Record<string, unknown>;
  /** 工具结果或嵌套内容块。 */
  content?: string | AnthropicContentBlock[];
  /** 服务端返回的其他内容块字段。 */
  [key: string]: unknown;
}

/** 一条输入消息；对话历史由调用方在每次请求中传入。 */
interface AnthropicMessage {
  /** 消息角色。 */
  role: AnthropicRole;
  /** 文本内容或结构化内容块。 */
  content: string | AnthropicContentBlock[];
}

/** Anthropic Messages API 的常用请求参数。 */
interface AnthropicRequest {
  /** 要调用的 Claude 模型名称。 */
  model: string;
  /** 每次请求需提供的最大输出词元数。 */
  max_tokens: number;
  /** 按顺序排列的对话消息，不包含 system 指令。 */
  messages: AnthropicMessage[];
  /** 系统级指令，可为文本或文本内容块。 */
  system?: string | Array<Record<string, unknown>>;
  /** 采样温度。 */
  temperature?: number;
  /** 核采样阈值。 */
  top_p?: number;
  /** Top-k 采样数量。 */
  top_k?: number;
  /** 是否以事件流方式返回响应。 */
  stream?: boolean;
  /** 停止生成的自定义字符串。 */
  stop_sequences?: string[];
  /** 可供模型调用的工具定义。 */
  tools?: Array<Record<string, unknown>>;
  /** 工具选择策略，例如自动选择、禁用或指定工具。 */
  tool_choice?: Record<string, unknown>;
  /** Claude 扩展思考配置。 */
  thinking?: { type: typeof LLM_CONSTANTS.anthropicThinking[keyof typeof LLM_CONSTANTS.anthropicThinking]; budget_tokens?: number; [key: string]: unknown };
  /** 提示词缓存等 beta 功能的版本标识。 */
  betas?: string[];
  /** Anthropic API 支持的其他请求字段。 */
  [key: string]: unknown;
}

/** Anthropic Messages API 的响应结构。 */
interface AnthropicResponse {
  /** 本条消息的唯一标识。 */
  id: string;
  /** 响应类型，通常为 `message`。 */
  type: string;
  /** 响应角色，通常为 `assistant`。 */
  role: AnthropicRole;
  /** 实际使用的模型名称。 */
  model: string;
  /** 文本、工具调用或其他内容块。 */
  content: AnthropicContentBlock[];
  /** 结束原因，例如 `end_turn`、`max_tokens` 或 `tool_use`。 */
  stop_reason: string | null;
  /** 命中的自定义停止字符串；未命中时为 null。 */
  stop_sequence: string | null;
  /** 输入与输出词元用量。 */
  usage?: Record<string, unknown>;
  /** 服务端返回的其他字段。 */
  [key: string]: unknown;
}

/** Anthropic 客户端配置。 */
interface AnthropicConfig extends SharedChatConfig {
  /** 完整 Messages API 地址；未指定时由公共 baseUrl 拼接协议路径。 */
  messagesUrl?: string;
  /** 未在请求选项中指定时使用的最大输出词元数。 */
  max_tokens?: number;
  /** Anthropic API 版本请求头；未指定时使用官方默认版本。 */
  anthropicVersion?: string;
  /** 覆盖 API Key 请求头名称；用于兼容采用 Bearer 认证的 Messages API。 */
  apiKeyHeader?: string;
  /** API Key 请求头前缀；Bearer 认证时设为 `Bearer `。 */
  apiKeyPrefix?: string;
  /** 合并到每次请求中的协议原生默认参数；单次请求参数优先级更高。 */
  defaultRequest?: Partial<Omit<AnthropicRequest, 'model' | 'messages'>>;
  /** 服务商特有的其他配置字段。 */
  [key: string]: unknown;
}

/** 无状态 Anthropic Messages 客户端；每次请求由调用方传入对话消息。 */
class AnthropicChat extends ChatClient<AnthropicConfig> {
  /** 设置请求地址、凭据和默认模型参数。 */
  constructor(config: AnthropicConfig = {}) { super(config); }

  /** 生成完整请求地址；派生类可重写以适配其他服务商。 */
  protected endpoint(): string {
    return this.endpointUrl(this.config.messagesUrl, this.config.baseUrl, LLM_CONSTANTS.endpoint.anthropicMessages);
  }

  /** 合并默认模型参数与单次请求选项。 */
  protected buildRequest(messages: AnthropicMessage[], options: Partial<AnthropicRequest> = {}): AnthropicRequest {
    const model = options.model ?? this.config.model;
    const maxTokens: unknown = options.max_tokens ?? this.config.defaultRequest?.max_tokens ?? this.config.max_tokens;
    if (!model?.trim()) throw new Error('Anthropic model is required');
    if (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 1) {
      throw new Error('Anthropic max_tokens must be a positive integer');
    }
    return {
      ...this.config.defaultRequest,
      ...options,
      model,
      max_tokens: maxTokens,
      messages,
    } as AnthropicRequest;
  }

  /** 发送请求并返回完整 Anthropic 消息响应。 */
  async create(messages: AnthropicMessage[], options: Partial<AnthropicRequest> = {}): Promise<AnthropicResponse> {
    const apiKey = this.resolveApiKey();
    if (!this.config.anthropicVersion?.trim()) throw new Error('Anthropic anthropicVersion is required');
    return this.postJson<AnthropicResponse>(this.endpoint(), {
      [this.config.apiKeyHeader ?? LLM_CONSTANTS.http.anthropicApiKeyHeader]: `${this.config.apiKeyPrefix ?? ''}${apiKey}`,
      [LLM_CONSTANTS.http.anthropicVersionHeader]: this.config.anthropicVersion,
      [LLM_CONSTANTS.http.anthropicContentTypeHeader]: LLM_CONSTANTS.http.contentTypeJson,
      ...this.config.headers,
    }, this.buildRequest(messages, options), LLM_CONSTANTS.error.anthropicMessages);
  }

  /** 发送请求并拼接响应中的文本块；工具调用等非文本块由 create 方法读取。 */
  async complete(messages: AnthropicMessage[], options?: Partial<AnthropicRequest>): Promise<string>;
  async complete(messages: UnifiedMessage[], options?: UnifiedOptions): Promise<string>;
  async complete(messages: Array<AnthropicMessage | UnifiedMessage>, options: Partial<AnthropicRequest> | UnifiedOptions = {}): Promise<string> {
    const system = messages
      .filter((message): message is UnifiedMessage => message.role === LLM_CONSTANTS.role.system || message.role === LLM_CONSTANTS.role.developer)
      .map((message) => message.content)
      .join(LLM_CONSTANTS.text.separator);
    const conversation: AnthropicMessage[] = messages
      .filter((message): message is AnthropicMessage | (UnifiedMessage & { role: typeof LLM_CONSTANTS.role.user | typeof LLM_CONSTANTS.role.assistant }) => message.role === LLM_CONSTANTS.role.user || message.role === LLM_CONSTANTS.role.assistant)
      .map((message) => ({ role: message.role, content: message.content }));
    const { maxOutputTokens, topP, ...nativeOptions } = options as Partial<AnthropicRequest> & UnifiedOptions;
    const requestOptions: Partial<AnthropicRequest> = {
      ...nativeOptions,
      ...(maxOutputTokens === undefined ? {} : { max_tokens: maxOutputTokens }),
      ...(topP === undefined ? {} : { top_p: topP }),
      ...(system ? { system } : {}),
    };
    const result = await this.create(conversation, requestOptions);
    const text = (result.content ?? [])
      .filter((block) => block.type === LLM_CONSTANTS.response.text && typeof block.text === 'string')
      .map((block) => block.text as string)
      .join('');
    if (!text) throw new Error(`${LLM_CONSTANTS.error.anthropicMessages} ${LLM_CONSTANTS.error.missingText}`);
    return text;
  }
}

export { AnthropicChat };
export type { AnthropicRole, AnthropicContentBlock, AnthropicMessage, AnthropicRequest, AnthropicResponse, AnthropicConfig };
