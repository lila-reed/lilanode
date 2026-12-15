import type { AgentSession } from '../../contracts/agent_session.js';
export type { AgentSession, AgentStep, AgentRunOptions, AgentResult } from '../../contracts/agent_session.js';

/** 与实现框架无关的宿主工具。处理器只接收通过校验的参数。 */
export type ToolHandler = (input: unknown) => unknown;

/** 可序列化的工具契约。handler 从可信注册表中解析。 */
export interface AgentTool {
  /** 向模型说明何时使用此工具。 */
  description: string;
  /** 处理器标识，可与模型看到的工具名不同。 */
  handler: string;
  /** 工具接收的对象型 JSON Schema。 */
  inputSchema: Record<string, unknown>;
  /** 成功返回值的对象型 JSON Schema。 */
  outputSchema: Record<string, unknown>;
  /** 比赛时间到期后是否仍可执行。 */
  allowAfterTimeout?: boolean;
}

/** 可内联的技能内容。 */
export interface AgentSkill {
  /** 技能标识。 */
  name: string;
  /** 适用的任务。 */
  description: string;
  /** 具体操作指令。 */
  instructions: string;
}

/** 可跨后端使用的 Agent 定义，连接和宿主函数单独绑定。 */
export interface AgentDefinition {
  /** 任务或角色实例编号。 */
  id: string;
  /** 展示名称。 */
  name: string;
  /** 任务规则和角色指令。 */
  instructions: string;
  /** 允许此实例使用的技能。 */
  skills?: AgentSkill[];
  /** 允许此实例使用的工具。 */
  tools?: Record<string, AgentTool>;
  /** 单次 generate 的模型步数上限，0 表示不限。 */
  maxSteps?: number;
  /** 仅显式开启时，跨 generate 恢复此助手的 Codex 对话线程。 */
  resumeConversation?: boolean;
}

/** 运行时绑定的依赖，不进入参数快照。 */
export interface AgentBindings {
  /** 按 handler 标识注册的服务端函数。 */
  handlers?: Readonly<Record<string, ToolHandler>>;
  /** 工具调用的时间门禁，拒绝时不得执行处理器。 */
  countdown?: {
    /** 获准后暂停工作时间。 */
    beginTool(allowAfterTimeout: boolean): boolean;
    /** 已获准的操作完成或失败后恢复计时。 */
    finishTool(): void;
  };
}

/** 已绑定模型连接的后端工厂，供新的 Agent SDK 实现。 */
export interface AgentRuntime {
  /** 支持任务级压缩的运行时在生成前绑定控制状态。 */
  bindContext?(context: AgentContext): void;
  /** 可选的独立联网检索，只接收公开关键词，返回实际搜索证据及独立用量。 */
  webSearch?(query: string, signal: AbortSignal, cached?: boolean, count?: number, contextSize?: 'low' | 'medium' | 'high'): Promise<{ text: string; searched: boolean; usage: object }>;
  /** 是否接受宿主提供的首轮图片。 */
  readonly supportsInputPng?: boolean;
  /** 只向实例提供此次任务所需的权限。 */
  createSession(definition: AgentDefinition, bindings?: AgentBindings): Promise<AgentSession>;
}

/** 校验动态配置，拒绝引用原型链或缺失的宿主函数。 */
export function resolveHandler(tool: AgentTool, bindings: AgentBindings): ToolHandler {
  const handlers = bindings.handlers;
  const handler = handlers && Object.hasOwn(handlers, tool.handler) ? handlers[tool.handler] : undefined;
  if (typeof handler !== 'function') throw new Error(`未注册工具处理器 ${tool.handler}`);
  return handler;
}

/** 两个运行时使用相同的默认步数及无限制约定。 */
export function stepLimit(definition: AgentDefinition): number {
  const steps = definition.maxSteps ?? DEFAULT_MAX_STEPS;
  if (!Number.isSafeInteger(steps) || steps < 0) throw new Error('maxSteps 应为非负整数');
  return steps;
}

const DEFAULT_MAX_STEPS = 10;

/** 单次生成的上下文控制。只记录活动上下文，不混用累计账单。 */
export interface AgentContext {
  /** 留空沿用模型默认压缩阈值。 */
  readonly threshold?: number;
  /** 模型目录公布的默认压缩点，仅用于进度显示，不覆盖 SDK 配置。 */
  readonly defaultThreshold?: number;
  /** 上一回合最后一次上下文采样。 */
  tokens?: number;
  /** 线程正在执行、等待压缩、正在压缩或已经结束。 */
  phase: 'running' | 'queued' | 'compacting' | 'closed';
  /** 最近一次主动请求的结果。 */
  result?: 'completed' | 'failed' | 'expired';
  /** 主助手可选的线程连续性存储；scope 由宿主生成且不包含凭据。 */
  readonly continuity?: {
    scope: string;
    load: () => string | undefined;
    save: (id: string) => void;
    /** 线程文件确实丢失时提供已完成工作的摘要，避免重复已完成操作。 */
    fallback?: () => string;
  };
}
