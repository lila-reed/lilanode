import { z } from 'zod';
import rawPrompts from '../../../../config/agents/wrapper_prompts.json' with { type: 'json' };
import { agentTextTemplate } from '../agent_text.js';

/** 兼容封装发送给模型的文本模板及所需的运行参数。 */
const WRAPPER_PROMPTS = z.strictObject({
  channel: agentTextTemplate('channel', 'instructions'),
  classifier: agentTextTemplate('instructions', 'categories'),
  evaluator: z.strictObject({
    system: agentTextTemplate('criteria'),
    user: agentTextTemplate('input', 'output'),
  }),
  harness: agentTextTemplate('task', 'maxTurns'),
  knowledge: z.strictObject({
    system: agentTextTemplate('instructions', 'context'),
    document: agentTextTemplate('id', 'text'),
  }),
  skill: agentTextTemplate('name', 'instructions'),
  subagentResultSeparator: z.string().min(1),
  workflow: agentTextTemplate('step', 'input'),
}).parse(rawPrompts);

export { WRAPPER_PROMPTS };
