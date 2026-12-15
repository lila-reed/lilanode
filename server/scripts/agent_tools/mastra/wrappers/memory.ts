import { CHAT_ROLE, chatCompletion, type ChatMessage } from './common.js';
import type { MemoryConfig } from './memory.config.js';

/** 将最近的历史消息与新问题一起提交给模型，模拟多轮对话记忆。 */
async function runWithMemory(config: MemoryConfig, prompt: string, history: ChatMessage[]): Promise<string> {
  if (!config.instructions) throw new Error('Memory instructions are required');
  if (!Number.isInteger(config.maxHistory) || config.maxHistory < 0) throw new Error('Memory maxHistory must be a non-negative integer');
  const messages: ChatMessage[] = [
    { role: CHAT_ROLE.system, content: config.instructions },
    ...history.slice(-config.maxHistory),
    { role: CHAT_ROLE.user, content: prompt },
  ];
  return chatCompletion(config, messages);
}

/** 创建 Mastra Memory 模块；需要持久化时应在宿主中配置 storage adapter。 */
async function createMastraMemory(config: MemoryConfig, options: Record<string, unknown> = {}) {
  const { Memory } = await import('@mastra/memory');
  if (!Number.isInteger(config.maxHistory) || config.maxHistory < 0) throw new Error('Memory maxHistory must be a non-negative integer');
  const { instructions, maxHistory, ...memoryConfig } = config;
  void instructions;
  void maxHistory;
  return new Memory({
    ...options,
    ...memoryConfig,
    options: { lastMessages: maxHistory, ...config.options },
  });
}

export { createMastraMemory, runWithMemory };
