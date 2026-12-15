import { ChatClient } from '../client.js';
import type { SharedChatConfig, UnifiedMessage, UnifiedOptions } from '../client.js';
import { LLM_CONSTANTS } from '../constants.js';

/** Responses API 中可传入的对话角色。 */
type ResponseRole = UnifiedMessage['role'];

/** 简单文本消息输入；复杂内容可直接使用 ResponsesInputItem。 */
interface ResponseMessage {
  /** 消息角色。 */
  role: ResponseRole;
  /** 消息文本内容。 */
  content: string;
}

/** Responses API 支持的常见输入条目；索引签名保留多模态及服务商扩展能力。 */
interface ResponsesInputItem {
  /** 条目类型，例如 `message`、`function_call` 或 `function_call_output`。 */
  type?: string;
  /** 消息发送者角色。 */
  role?: ResponseRole | typeof LLM_CONSTANTS.role.tool;
  /** 文本或结构化内容；具体格式由条目类型决定。 */
  content?: string | Array<Record<string, unknown>>;
  /** 函数调用 ID，用于关联函数调用及其结果。 */
  call_id?: string;
  /** 函数名称。 */
  name?: string;
  /** 函数参数或执行结果。 */
  arguments?: string;
  /** 函数或工具执行后返回的文本结果。 */
  output?: string;
  /** 其他 Responses API 输入字段。 */
  [key: string]: unknown;
}

/** Responses API 的常用请求参数。 */
interface ResponsesRequest {
  /** 要调用的模型名称。 */
  model: string;
  /** 本轮输入；可用文本消息数组，也可传入结构化条目。 */
  input: string | ResponseMessage[] | ResponsesInputItem[];
  /** 额外的系统或开发者指令。 */
  instructions?: string;
  /** 是否保存响应，以便后续通过 previous_response_id 延续对话。 */
  store?: boolean;
  /** 前序响应 ID，用于由服务端延续对话上下文。 */
  previous_response_id?: string;
  /** 最大输出词元数。 */
  max_output_tokens?: number;
  /** 采样温度；仅在模型支持时使用。 */
  temperature?: number;
  /** 核采样阈值；仅在模型支持时使用。 */
  top_p?: number;
  /** 是否流式返回事件。 */
  stream?: boolean;
  /** 输出格式约束，例如文本或 JSON 模式。 */
  text?: { format?: Record<string, unknown>; [key: string]: unknown };
  /** 推理模型的推理强度设置。 */
  reasoning?: { effort?: typeof LLM_CONSTANTS.reasoningEffort[keyof typeof LLM_CONSTANTS.reasoningEffort]; [key: string]: unknown };
  /** 可供模型调用的工具，例如函数工具。 */
  tools?: Array<Record<string, unknown>>;
  /** 工具选择策略，例如 `auto`、`none`、`required` 或指定工具。 */
  tool_choice?: typeof LLM_CONSTANTS.toolChoice[keyof typeof LLM_CONSTANTS.toolChoice] | Record<string, unknown>;
  /** 是否允许模型在一轮中并行调用多个工具。 */
  parallel_tool_calls?: boolean;
  /** 服务商支持的其他请求字段。 */
  [key: string]: unknown;
}

/** Responses API 返回的完整响应；输出条目保留原始结构供调用方处理。 */
interface ResponsesResult {
  /** 响应唯一标识，可用于后续续接对话。 */
  id: string;
  /** 响应对象类型，通常为 `response`。 */
  object: string;
  /** 响应状态，例如 `completed` 或 `incomplete`。 */
  status: string;
  /** 实际使用的模型。 */
  model: string;
  /** 有序输出条目，可能包含文本、拒绝内容或工具调用。 */
  output: Array<Record<string, unknown>>;
  /** 输入、输出及总词元用量（若服务返回）。 */
  usage?: Record<string, unknown>;
  /** 输出文本便捷字段，部分兼容服务可能提供。 */
  output_text?: string;
  /** 服务商返回的其他字段。 */
  [key: string]: unknown;
}

/** Responses 客户端配置；结构与 ChatCompletionConfig 接近，便于统一调用。 */
interface ResponsesConfig extends SharedChatConfig {
  /** 完整 Responses 请求地址，优先于 baseUrl。 */
  responsesUrl?: string;
  /** 合并到每次请求中的协议原生默认参数；单次请求参数优先级更高。 */
  defaultRequest?: Partial<Omit<ResponsesRequest, 'model' | 'input'>>;
  /** 服务商特有的配置扩展字段。 */
  [key: string]: unknown;
}

/** 无状态 Responses API 客户端；可传入完整 input，也可通过响应 ID 续接上下文。 */
class Responses extends ChatClient<ResponsesConfig> {
  /** 配置请求地址、凭据和模型默认值。 */
  constructor(config: ResponsesConfig = {}) { super(config); }

  /** 生成请求地址；派生类可重写以适配其他服务商。 */
  protected endpoint(): string {
    return this.endpointUrl(this.config.responsesUrl, this.config.baseUrl, LLM_CONSTANTS.endpoint.responses);
  }

  /** 合并默认模型与单次请求参数。 */
  protected buildRequest(input: ResponsesRequest['input'], options: Partial<ResponsesRequest> = {}): ResponsesRequest {
    const model = options.model ?? this.config.model;
    if (!model?.trim()) throw new Error('Responses model is required');
    return {
      ...this.config.defaultRequest,
      ...options,
      model,
      input,
    } as ResponsesRequest;
  }

  /** 发送请求并返回完整的 Responses API 响应。 */
  async create(input: ResponsesRequest['input'], options: Partial<ResponsesRequest> = {}): Promise<ResponsesResult> {
    const apiKey = this.resolveApiKey();
    return this.postJson<ResponsesResult>(this.endpoint(), {
      [LLM_CONSTANTS.http.authorizationHeader]: `${LLM_CONSTANTS.http.bearerPrefix}${apiKey}`,
      [LLM_CONSTANTS.http.contentTypeHeader]: LLM_CONSTANTS.http.contentTypeJson,
      ...this.config.headers,
    }, this.buildRequest(input, options), LLM_CONSTANTS.error.responses);
  }

  /** 发起请求并提取助手的纯文本回复，兼容标准输出条目和 output_text 字段。 */
  async complete(input: ResponsesRequest['input'], options?: Partial<ResponsesRequest>): Promise<string>;
  async complete(messages: UnifiedMessage[], options?: UnifiedOptions): Promise<string>;
  async complete(input: ResponsesRequest['input'], options: Partial<ResponsesRequest> | UnifiedOptions = {}): Promise<string> {
    const { maxOutputTokens, topP, ...nativeOptions } = options as Partial<ResponsesRequest> & UnifiedOptions;
    const requestOptions: Partial<ResponsesRequest> = {
      ...nativeOptions,
      ...(maxOutputTokens === undefined ? {} : { max_output_tokens: maxOutputTokens }),
      ...(topP === undefined ? {} : { top_p: topP }),
    };
    const result = await this.create(input, requestOptions);
    if (typeof result.output_text === 'string') return result.output_text;
    const texts: string[] = [];
    for (const item of result.output ?? []) {
      if (item.type !== LLM_CONSTANTS.response.message || !Array.isArray(item.content)) continue;
      for (const part of item.content) {
        if (part && typeof part === 'object' && (part.type === LLM_CONSTANTS.response.outputText || part.type === LLM_CONSTANTS.response.text) && typeof part.text === 'string') {
          texts.push(part.text);
        }
      }
    }
    if (!texts.length) throw new Error(`${LLM_CONSTANTS.error.responses} ${LLM_CONSTANTS.error.missingText}`);
    return texts.join('');
  }
}

export { Responses };
export type { ResponseRole, ResponseMessage, ResponsesInputItem, ResponsesRequest, ResponsesResult, ResponsesConfig };
