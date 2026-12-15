/** 各 LLM 协议共用的 provider、角色、端点、默认值和错误提示常量。 */
const LLM_CONSTANTS = {
  /** 工厂配置使用的协议标识。 */
  provider: {
    completions: 'completions',
    responses: 'responses',
    anthropic: 'anthropic',
  },
  /** 对话消息和结构化输入条目使用的角色标识。 */
  role: {
    system: 'system',
    developer: 'developer',
    user: 'user',
    assistant: 'assistant',
    tool: 'tool',
    function: 'function',
  },
  /** HTTP 方法、认证头及内容类型。 */
  http: {
    post: 'POST',
    contentTypeHeader: 'Content-Type',
    contentTypeJson: 'application/json',
    authorizationHeader: 'Authorization',
    bearerPrefix: 'Bearer ',
    anthropicApiKeyHeader: 'x-api-key',
    anthropicVersionHeader: 'anthropic-version',
    anthropicContentTypeHeader: 'content-type',
  },
  /** 各协议端点，以及 DeepSeek 的 Anthropic 兼容路径前缀。 */
  endpoint: {
    chatCompletions: '/chat/completions',
    responses: '/responses',
    anthropicMessages: '/v1/messages',
    deepseekAnthropic: '/anthropic',
  },
  /** 服务响应中用来区分文本输出条目的 type 值。 */
  response: {
    message: 'message',
    outputText: 'output_text',
    text: 'text',
  },
  /** Chat Completions API 支持的输出格式名称。 */
  outputFormat: {
    text: 'text',
    jsonObject: 'json_object',
    jsonSchema: 'json_schema',
  },
  /** Anthropic 扩展思考模式。 */
  anthropicThinking: {
    enabled: 'enabled',
    disabled: 'disabled',
    adaptive: 'adaptive',
  },
  /** Chat Completions 旧版函数调用策略。 */
  completionFunctionCall: {
    none: 'none',
    auto: 'auto',
  },
  /** Responses 和 Chat Completions API 的工具选择策略。 */
  toolChoice: {
    none: 'none',
    auto: 'auto',
    required: 'required',
  },
  /** Responses API 的推理强度选项。 */
  reasoningEffort: {
    none: 'none',
    minimal: 'minimal',
    low: 'low',
    medium: 'medium',
    high: 'high',
    xhigh: 'xhigh',
  },
  /** 统一错误文本片段；服务商名称由调用方补充。 */
  error: {
    missingApiKey: 'Missing API key in environment variable',
    factoryNotRegistered: 'Chat client factory has not been registered',
    chatCompletions: 'Chat Completions API',
    responses: 'Responses API',
    anthropicMessages: 'Anthropic Messages API',
    missingText: 'response did not contain text content',
  },
  /** 拼接多条系统或开发者指令时使用的分隔符。 */
  text: {
    separator: '\n\n',
  },
} as const;

export { LLM_CONSTANTS };
