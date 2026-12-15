import type { AgentConfig } from '@mastra/core/agent';

/** Agent 配置：必填字段由调用方提供，其余字段对应 Mastra AgentConfig 的可选项。 */
class AgentsConfig {
  /** 创建 Agent 配置；缺失的必填字段会在使用时被拒绝。 */
  constructor(options: Partial<AgentsConfig> = {}) {
    Object.assign(this, options);
  }

  /**【必填】Mastra 中唯一的 Agent ID。 */
  id!: AgentConfig['id'];
  /**【必填】Agent 的展示名称。 */
  name!: AgentConfig['name'];
  /**【必填】Agent 的系统指令，可使用 Mastra 支持的动态指令形式。 */
  instructions!: AgentConfig['instructions'];
  /**【必填】Agent 使用的模型、模型配置或模型回退列表。 */
  model!: AgentConfig['model'];

  // 基础信息与筛选
  /**【可选】说明 Agent 的用途，供调用方或 UI 展示。 */
  description?: AgentConfig['description'];
  /**【可选】供筛选 Agent 使用的静态元数据或动态元数据。 */
  metadata?: AgentConfig['metadata'];

  // 模型执行与默认选项
  /**【可选】vNext 执行接口的默认选项。 */
  defaultOptions?: AgentConfig['defaultOptions'];
  /**【可选】旧版 generate() 的默认选项。 */
  defaultGenerateOptionsLegacy?: AgentConfig['defaultGenerateOptionsLegacy'];
  /**【可选】旧版 stream() 的默认选项。 */
  defaultStreamOptionsLegacy?: AgentConfig['defaultStreamOptionsLegacy'];
  /**【可选】network() 的默认选项。 */
  defaultNetworkOptions?: AgentConfig['defaultNetworkOptions'];
  /**【可选】模型请求失败时的最大重试次数。 */
  maxRetries?: AgentConfig['maxRetries'];

  // Agent 能力与协作
  /**【可选】Agent 可调用的工具，支持静态对象或动态解析函数。 */
  tools?: AgentConfig['tools'];
  /**【可选】可委派任务的子 Agent 集合。 */
  agents?: AgentConfig['agents'];
  /**【可选】Agent 可调用的工作流集合。 */
  workflows?: AgentConfig['workflows'];
  /**【可选】供 Agent 按需加载的技能集合。 */
  skills?: AgentConfig['skills'];
  /**【可选】技能文件的解析格式。 */
  skillsFormat?: AgentConfig['skillsFormat'];

  // 记忆、知识与运行上下文
  /**【可选】为 Agent 提供对话记忆。 */
  memory?: AgentConfig['memory'];
  /**【可选】Agent 可查询的知识库实例或知识库 ID。 */
  knowledge?: AgentConfig['knowledge'];
  /**【可选】限定每次运行可访问的 scope。 */
  scopes?: AgentConfig['scopes'];
  /**【可选】校验请求上下文结构的 Schema。 */
  requestContextSchema?: AgentConfig['requestContextSchema'];
  /**【可选】Agent 可访问的文件系统、沙箱和工作区工具。 */
  workspace?: AgentConfig['workspace'];

  // 模型输入、输出与错误处理
  /**【可选】处理模型输入的处理器或工作流。 */
  inputProcessors?: AgentConfig['inputProcessors'];
  /**【可选】处理模型输出的处理器或工作流。 */
  outputProcessors?: AgentConfig['outputProcessors'];
  /**【可选】输入、输出处理器触发重试的最大次数。 */
  maxProcessorRetries?: AgentConfig['maxProcessorRetries'];
  /**【可选】处理模型调用错误的处理器。 */
  errorProcessors?: AgentConfig['errorProcessors'];
  /**【可选】是否启用错误处理器的默认行为。 */
  errorProcessorDefaults?: AgentConfig['errorProcessorDefaults'];

  // 集成与交互
  /**【可选】Agent 接收和处理消息的平台通道。 */
  channels?: AgentConfig['channels'];
  /**【可选】Agent 可使用的浏览器实例。 */
  browser?: AgentConfig['browser'];
  /**【可选】Agent 可使用的语音能力。 */
  voice?: AgentConfig['voice'];
  /**【可选】Agent 使用的消息发布订阅实现。 */
  pubsub?: AgentConfig['pubsub'];

  // 生命周期、调度与评估
  /**【可选】工具调用前后的钩子。 */
  hooks?: AgentConfig['hooks'];
  /**【可选】流式执行的持久化与执行引擎配置。 */
  durable?: AgentConfig['durable'];
  /**【可选】Agent 的后台任务行为。 */
  backgroundTasks?: AgentConfig['backgroundTasks'];
  /**【可选】Agent 通知的投递与处理策略。 */
  notifications?: AgentConfig['notifications'];
  /**【可选】Agent 可处理的信号 provider。 */
  signals?: AgentConfig['signals'];
  /**【可选】启用 Agent 目标跟踪及完成判定。 */
  goal?: AgentConfig['goal'];
  /**【可选】Agent 执行后自动运行的评分器。 */
  scorers?: AgentConfig['scorers'];

  // Mastra 与底层配置
  /**【可选】注册此 Agent 的 Mastra 实例。 */
  mastra?: AgentConfig['mastra'];
  /**【可选】创建 Agent 时传给 Mastra 的底层选项。 */
  options?: AgentConfig['options'];
  /**【可选】用于保留或序列化 Agent 原始配置的数据。 */
  rawConfig?: AgentConfig['rawConfig'];
  /**【可选】转换工具输入负载的策略。 */
  transform?: AgentConfig['transform'];
}

export { AgentsConfig };
