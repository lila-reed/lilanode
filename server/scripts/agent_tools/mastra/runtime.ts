import type { Agent } from '@mastra/core/agent';
import { createSkill } from '@mastra/core/skills';
import { createTool, type ToolExecutionContext } from '@mastra/core/tools';
import { z } from 'zod';
import { AGENT_EVENT } from '../../contracts/agent_protocol.js';
import toolFeedback from '../../../config/agents/tool_feedback.json' with { type: 'json' };
import { stepLimit, type AgentBindings, type AgentDefinition, type AgentRuntime, type AgentSession } from '../common/runtime.js';
import { AgentsConfig } from './wrappers/agents.config.js';
import { createMastraAgent } from './wrappers/agents.js';

/** 仅保留模型工作记录字段，排除供应商传输和认证信息。 */
const STREAM_FIELDS = new Set(['id', 'text', 'textDelta', 'toolName', 'toolCallId', 'args', 'input', 'result', 'output',
  'isError', 'step', 'stepNumber', 'stepRunId', 'finishReason', 'usage', 'reason', 'totalUsage', 'responseFormat']);
const CONTENT_FILTER = 'content-filter';

/** 将原生流转为统一事件，保留实验台所需的 Mastra 事件名。 */
export function adaptMastraAgent(agent: Agent): AgentSession {
  return {
    async generate(prompt, { abortSignal, prepareStep, onEvent } = {}) {
      abortSignal?.throwIfAborted();
      const stream = await agent.stream(prompt, { abortSignal, prepareStep });
      for await (const event of stream.fullStream) {
        const payload = 'payload' in event ? event.payload : undefined;
        if (event.type === AGENT_EVENT.error) {
          throw (payload as { error?: unknown } | undefined)?.error ?? payload ?? new Error('模型流执行失败');
        }
        // 步骤结束时的 output 含整个历史和内部请求，只归档各次独立工具结果。
        const data = payload && typeof payload === 'object'
          ? Object.fromEntries(Object.entries(payload).filter(([key]) => STREAM_FIELDS.has(key)
            && (key !== 'output' || event.type === AGENT_EVENT.toolResult))) : {};
        await onEvent?.(event.type, data);
      }
      abortSignal?.throwIfAborted();
      const text = await stream.text;
      if (await stream.finishReason === CONTENT_FILTER) throw new Error('模型服务拒绝生成（内容过滤）');
      return { text };
    },
  };
}

/** 原生模型与存储等部署依赖由服务端传入。 */
type MastraConnection = Pick<AgentsConfig, 'model' | 'mastra' | 'defaultOptions' | 'maxRetries'>;

/** 保留原生 API 供需要 ToolExecutionContext 的旧调用者使用。 */
export type MastraHandler = (input: unknown, context: ToolExecutionContext) => unknown;

/** 原生与统一调用路径共用同一套装配和计时规则。 */
export async function buildMastraAgent(
  connection: MastraConnection,
  definition: AgentDefinition,
  bindings: Pick<AgentBindings, 'countdown'> & { /** 可选的宿主工具。 */ handlers?: Readonly<Record<string, MastraHandler>> },
): Promise<Agent> {
  const { id, name, instructions, tools = {}, skills = [] } = definition;
  const maxSteps = stepLimit(definition);
  const { countdown, handlers } = bindings;
  return createMastraAgent(new AgentsConfig({
    ...connection, id, name, instructions,
    defaultOptions: {
      ...connection.defaultOptions,
      ...(maxSteps ? { maxSteps } : { stopWhen: () => false }),
    },
    skills: skills.map(skill => createSkill(skill)),
    hooks: countdown && {
      beforeToolCall: ({ toolName }) => {
        const allowed = Object.hasOwn(tools, toolName) && tools[toolName].allowAfterTimeout === true;
        if (!countdown.beginTool(allowed)) return { proceed: false, output: { error: toolFeedback.lab.timeLimitReached } };
      },
      afterToolCall: () => countdown.finishTool(),
    },
    tools: Object.fromEntries(Object.entries(tools).map(([id, tool]) => {
      const execute = handlers && Object.hasOwn(handlers, tool.handler) ? handlers[tool.handler] : undefined;
      if (typeof execute !== 'function') throw new Error(`未注册工具处理器 ${tool.handler}`);
      return [id, createTool({
        id, description: tool.description,
        inputSchema: z.fromJSONSchema(tool.inputSchema),
        outputSchema: z.fromJSONSchema(tool.outputSchema),
        execute: async (input, context) => execute(input, context),
      })];
    })),
  }));
}

/** 使用 Mastra 的原生技能、工具和模型循环执行公共定义。 */
export function createMastraRuntime(connection: MastraConnection): AgentRuntime {
  return {
    async createSession(definition, bindings = {}) {
      return adaptMastraAgent(await buildMastraAgent(connection, definition, bindings));
    },
  };
}
