import { CHAT_ROLE, chatCompletion } from './common.js';
import type { ChannelsConfig } from './channels.config.js';
import { renderAgentText } from '../agent_text.js';
import { WRAPPER_PROMPTS } from './prompts.js';

/** 处理一条通道消息，生成回复，并在配置发送回调时将回复投递回通道。 */
async function handleChannelMessage(config: ChannelsConfig, message: string): Promise<string> {
  const { channel, instructions } = config;
  if (!channel) throw new Error('Channel name is required');
  if (!instructions) throw new Error('Channel instructions are required');
  const reply = await chatCompletion(config, [
    { role: CHAT_ROLE.system, content: renderAgentText(WRAPPER_PROMPTS.channel, { channel, instructions }) },
    { role: CHAT_ROLE.user, content: message },
  ]);
  await config.send?.(channel, reply);
  return reply;
}

/** 创建 Mastra 原生通道注册器；具体平台适配器由宿主应用提供。 */
async function createMastraChannels(config: ChannelsConfig, options: Record<string, unknown> = {}) {
  const { AgentChannels } = await import('@mastra/core/channels');
  if (!config.adapters || Object.keys(config.adapters).length === 0) throw new Error('At least one channel adapter is required');
  return new AgentChannels({ ...options, ...config });
}

export { createMastraChannels, handleChannelMessage };
