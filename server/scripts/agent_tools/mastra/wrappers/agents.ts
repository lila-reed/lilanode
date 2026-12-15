import { CHAT_ROLE, chatCompletion } from './common.js';
import type { AgentsConfig } from './agents.config.js';
import type { ModelConnectionConfig } from './common.js';
import type { AgentConfig } from '@mastra/core/agent';

type AgentRunConfig = ModelConnectionConfig & { instructions: string };

/** 使用兼容 OpenAI Completions 的模型，根据 Agent 配置生成回复。 */
async function runAgent(config: AgentRunConfig, prompt: string): Promise<string> {
  if (!config.instructions) throw new Error('Agent instructions are required');
  return chatCompletion(config, [
    { role: CHAT_ROLE.system, content: config.instructions },
    { role: CHAT_ROLE.user, content: prompt },
  ]);
}

/**
 * 创建原生 Mastra Agent，可将返回值注册到 Mastra 实例。
 * 示例：`const agent = await createMastraAgent(config)`。
 */
async function createMastraAgent(config: AgentsConfig, options: Record<string, unknown> = {}) {
  const { Agent } = await import('@mastra/core/agent');
  if (!config.id || !config.name || !config.instructions || !config.model) {
    throw new Error('Agent id, name, instructions and model are required');
  }
  return new Agent({ ...options, ...config } as AgentConfig);
}

export { createMastraAgent, runAgent };
