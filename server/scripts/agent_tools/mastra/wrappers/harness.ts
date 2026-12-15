import { CHAT_ROLE, chatCompletion } from './common.js';
import type { HarnessConfig } from './harness.config.js';
import { renderAgentText } from '../agent_text.js';
import { WRAPPER_PROMPTS } from './prompts.js';

/** 以一次模型调用推进配置中的目标；适合验证任务提示和模型连接。 */
async function runHarness(config: HarnessConfig, task = config.goal): Promise<string> {
  if (!config.instructions) throw new Error('Harness instructions are required');
  if (!Number.isInteger(config.maxTurns) || config.maxTurns < 1) throw new Error('Harness maxTurns must be a positive integer');
  if (!task.trim()) {
    throw new Error('A harness goal is required');
  }

  return chatCompletion(config, [
    { role: CHAT_ROLE.system, content: config.instructions },
    { role: CHAT_ROLE.user, content: renderAgentText(WRAPPER_PROMPTS.harness, { task, maxTurns: config.maxTurns }) },
  ]);
}

/** 根据宿主提供的 AgentController 选项创建 Mastra Harness。 */
async function createMastraHarness(config: HarnessConfig, options: Record<string, unknown> = {}) {
  const { Harness } = await import('@mastra/core/harness');
  if (!config.id) throw new Error('Harness id is required');
  if (!config.modes?.length) throw new Error('At least one harness mode is required');
  return new Harness({ ...options, ...config });
}

export { createMastraHarness, runHarness };
