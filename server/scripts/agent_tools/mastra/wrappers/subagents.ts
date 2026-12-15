import { CHAT_ROLE, chatCompletion } from './common.js';
import type { SubagentsConfig } from './subagents.config.js';
import type { ModelConnectionConfig } from './common.js';
import { WRAPPER_PROMPTS } from './prompts.js';

type SubagentsRunConfig = ModelConnectionConfig & {
  agents: Array<{ id: string; instructions: string }>;
  synthesisInstructions: string;
};

/** 专家 Agent 的执行结果及最终汇总文本。 */
interface SubagentResult {
  /** 每个专家 Agent 按配置顺序返回的结果。 */
  results: string[];

  /** 将专家结果整合后的最终文本。 */
  summary: string;
}

/** 将任务并行交给配置的专家模型，并额外生成汇总结果。 */
async function delegateToSubagents(
  config: SubagentsRunConfig,
  task: string,
): Promise<SubagentResult> {
  if (!config.agents?.length) throw new Error('At least one subagent is required');
  for (const agent of config.agents) {
    if (!agent.instructions) throw new Error(`Subagent ${agent.id || '(unknown)'} instructions are required`);
  }
  if (!config.synthesisInstructions) throw new Error('Subagent synthesisInstructions is required');
  const agents = config.agents;

  const results = await Promise.all(agents.map(agent => chatCompletion(config, [
    { role: CHAT_ROLE.system, content: agent.instructions },
    { role: CHAT_ROLE.user, content: task },
  ])));

  const summary = await chatCompletion(config, [
    { role: CHAT_ROLE.system, content: config.synthesisInstructions },
    { role: CHAT_ROLE.user, content: results.join(WRAPPER_PROMPTS.subagentResultSeparator) },
  ]);

  return { results, summary };
}

/** 创建注册了专家 Agent 的原生 Mastra supervisor。 */
async function createMastraSupervisor(config: SubagentsConfig, options: Record<string, unknown> = {}) {
  const { Agent } = await import('@mastra/core/agent');
  if (!config.supervisorAgent) throw new Error('Subagents supervisorAgent is required');
  if (!config.supervisorAgent.id || !config.supervisorAgent.name || !config.supervisorAgent.instructions || !config.supervisorAgent.model) {
    throw new Error('Supervisor Agent id, name, instructions and model are required');
  }
  if (!config.agents?.length) throw new Error('At least one subagent is required');
  for (const agent of config.agents) {
    if (!agent.id || !agent.name || !agent.instructions || !agent.model) {
      throw new Error('Every subagent must provide id, name, instructions and model');
    }
  }
  const agents = Object.fromEntries(config.agents.map(agent => [
    agent.id,
    new Agent({
      ...agent,
    }),
  ]));
  return new Agent({
    ...options,
    ...config.supervisorAgent,
    agents,
  });
}

export { createMastraSupervisor, delegateToSubagents };
export type { SubagentResult };
