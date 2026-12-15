import { ChatClient } from '../client.js';
import type { SharedChatConfig, UnifiedMessage, UnifiedOptions } from '../client.js';
import { LLM_CONSTANTS } from '../constants.js';

/** 对话消息角色；`tool` 和 `function` 表示工具或函数的执行结果。 */
type ChatRole =
  | typeof LLM_CONSTANTS.role.system
  | typeof LLM_CONSTANTS.role.developer
  | typeof LLM_CONSTANTS.role.user
  | typeof LLM_CONSTANTS.role.assistant
  | typeof LLM_CONSTANTS.role.tool
  | typeof LLM_CONSTANTS.role.function;

/** 单条输入消息；每次请求的完整历史由调用方传入。 */
interface ChatMessage {
  /** 消息发送者或结果类型。 */
  role: ChatRole;
  /** 文本内容；助手仅返回工具调用时可以为 `null`。 */
  content: string | null;
  /** 可选的参与者名称，用于区分相同角色的消息。 */
  name?: string;
  /** 此消息所响应的工具调用 ID（用于 `tool` 角色）。 */
  tool_call_id?: string;
  /** 服务提供商扩展字段，例如多模态内容或工具调用。 */
  [key: string]: unknown;
}

interface ChatCompletionRequest {
  /** 服务提供商识别的模型名称。 */
  model: string;
  /** 按顺序排列的提示消息，包含调用方提供的对话历史。 */
  messages: ChatMessage[];
  /** 根据词元出现频率施加惩罚，通常取值范围为 -2 到 2。 */
  frequency_penalty?: number;
  /** 选择旧版函数调用方式，或由模型决定（`auto` / `none`）。 */
  function_call?: typeof LLM_CONSTANTS.completionFunctionCall[keyof typeof LLM_CONSTANTS.completionFunctionCall] | { name: string };
  /** 旧版函数定义；新集成建议使用 `tools`。 */
  functions?: Array<Record<string, unknown>>;
  /** 按词元 ID 设置的采样偏置。 */
  logit_bias?: Record<string, number>;
  /** 是否在响应中包含词元对数概率。 */
  logprobs?: boolean;
  /** 返回对数概率时，包含的最高概率候选词元数量。 */
  top_logprobs?: number;
  /** 生成词元数量上限（旧字段，建议使用 `max_completion_tokens`）。 */
  max_tokens?: number;
  /** 生成词元数量上限，包含可见内容和推理词元。 */
  max_completion_tokens?: number;
  /** 要生成的候选回复数量。 */
  n?: number;
  /** 根据词元是否出现过施加惩罚，通常取值范围为 -2 到 2。 */
  presence_penalty?: number;
  /** 限定输出格式；`json_schema` 可包含服务提供商定义的格式字段。 */
  response_format?: { type: typeof LLM_CONSTANTS.outputFormat[keyof typeof LLM_CONSTANTS.outputFormat]; [key: string]: unknown };
  /** 采样随机种子提示；不能保证输出完全一致。 */
  seed?: number;
  /** 服务等级；仅在服务提供商支持时生效。 */
  service_tier?: string;
  /** 遇到指定字符串时停止生成。 */
  stop?: string | string[] | null;
  /** 是否以服务器发送事件流返回结果，而非一次性 JSON 响应。 */
  stream?: boolean;
  /** 流式响应的用量统计及相关选项。 */
  stream_options?: Record<string, unknown>;
  /** 采样随机程度，通常取值范围为 0 到 2。 */
  temperature?: number;
  /** 工具选择方式：禁用、自动选择、必须调用或指定某个工具。 */
  tool_choice?: typeof LLM_CONSTANTS.toolChoice[keyof typeof LLM_CONSTANTS.toolChoice] | Record<string, unknown>;
  /** 可供模型调用的工具，通常为函数定义。 */
  tools?: Array<Record<string, unknown>>;
  /** 核采样阈值，通常取值范围为 0 到 1。 */
  top_p?: number;
  /** 是否允许助手在单轮回复中发起多个工具调用。 */
  parallel_tool_calls?: boolean;
  /** 可选的调用方标识，用于滥用行为监测。 */
  user?: string;
  /** 服务提供商特有的其他请求字段。 */
  [key: string]: unknown;
}

interface ChatCompletionResponse {
  /** 本次回复的唯一标识。 */
  id: string;
  /** 响应对象类型，通常为 `chat.completion`。 */
  object: string;
  /** 创建时间，使用 Unix 秒级时间戳。 */
  created: number;
  /** 实际生成回复的模型名称。 */
  model: string;
  /** 生成的候选回复；每项都包含各自的结束原因。 */
  choices: Array<{
    /** 候选回复的序号，从 0 开始。 */
    index: number;
    /** 助手回复，可包含工具调用或拒绝原因。 */
    message: ChatMessage & { tool_calls?: Array<Record<string, unknown>>; refusal?: string | null };
    /** 生成结束原因，例如 `stop`、`length` 或 `tool_calls`。 */
    finish_reason: string | null;
    /** 请求且服务支持时返回的词元对数概率。 */
    logprobs?: unknown;
  }>;
  /** 服务返回时包含的提示词、回复及总词元用量。 */
  usage?: Record<string, unknown>;
  /** 服务提供商特有的其他响应字段。 */
  [key: string]: unknown;
}

interface ChatCompletionConfig extends SharedChatConfig {
  /** 完整请求地址；用于自定义默认地址拼接规则。 */
  chatUrl?: string;
  /** 默认采样温度。 */
  temperature?: number;
  /** 合并到每次请求中的协议原生默认参数；单次请求参数优先级更高。 */
  defaultRequest?: Partial<Omit<ChatCompletionRequest, 'model' | 'messages'>>;
  /** 服务提供商特有的配置扩展字段。 */
  [key: string]: unknown;
}

/** 无状态的 Chat Completions 客户端；每次调用都由调用方传入对话历史。 */
class ChatCompletion extends ChatClient<ChatCompletionConfig> {
  /** 配置请求地址、凭据、默认参数及服务商特有行为。 */
  constructor(config: ChatCompletionConfig = {}) { super(config); }

  /** 生成完整请求地址；派生类可为其他服务商重写此方法。 */
  protected endpoint(): string {
    return this.endpointUrl(this.config.chatUrl, this.config.baseUrl, LLM_CONSTANTS.endpoint.chatCompletions);
  }

  /** 将模型默认值与单次请求参数合并为实际发送的请求。 */
  protected buildRequest(messages: ChatMessage[], options: Partial<ChatCompletionRequest> = {}): ChatCompletionRequest {
    const model = options.model ?? this.config.model;
    if (!model?.trim()) throw new Error('Chat Completions model is required');
    return {
      ...this.config.defaultRequest,
      ...(this.config.temperature === undefined ? {} : { temperature: this.config.temperature }),
      ...options,
      model,
      messages,
    } as ChatCompletionRequest;
  }

  /** 发送请求并返回完整的服务响应。 */
  async create(messages: ChatMessage[], options: Partial<ChatCompletionRequest> = {}): Promise<ChatCompletionResponse> {
    const apiKey = this.resolveApiKey();
    return this.postJson<ChatCompletionResponse>(this.endpoint(), {
      [LLM_CONSTANTS.http.authorizationHeader]: `${LLM_CONSTANTS.http.bearerPrefix}${apiKey}`,
      [LLM_CONSTANTS.http.contentTypeHeader]: LLM_CONSTANTS.http.contentTypeJson,
      ...this.config.headers,
    }, this.buildRequest(messages, options), LLM_CONSTANTS.error.chatCompletions);
  }

  /** 发送请求并返回第一个候选回复中的文本内容。 */
  async complete(messages: ChatMessage[], options?: Partial<ChatCompletionRequest>): Promise<string>;
  async complete(messages: UnifiedMessage[], options?: UnifiedOptions): Promise<string>;
  async complete(messages: ChatMessage[] | UnifiedMessage[], options: Partial<ChatCompletionRequest> | UnifiedOptions = {}): Promise<string> {
    const { maxOutputTokens, topP, ...nativeOptions } = options as Partial<ChatCompletionRequest> & UnifiedOptions;
    const requestOptions: Partial<ChatCompletionRequest> = {
      ...nativeOptions,
      ...(maxOutputTokens === undefined ? {} : { max_tokens: maxOutputTokens }),
      ...(topP === undefined ? {} : { top_p: topP }),
    };
    const response = await this.create(messages as ChatMessage[], requestOptions);
    const content = response.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error(`${LLM_CONSTANTS.error.chatCompletions} ${LLM_CONSTANTS.error.missingText}`);
    return content;
  }
}

export { ChatCompletion };
export type { ChatRole, ChatMessage, ChatCompletionRequest, ChatCompletionResponse, ChatCompletionConfig };
