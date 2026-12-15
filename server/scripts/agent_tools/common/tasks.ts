import type { AgentSession } from './runtime.js';

/** 透传给会话生成调用的选项。 */
export interface AgentTaskOptions {
  /** 用于取消生成的信号。 */
  abortSignal?: AbortSignal;
}

/** 调用方提供给 Agent 的合法动作。 */
export interface AgentLegalAction {
  /** 调用方可解析回动作的稳定标识。 */
  id: string;
  /** 面向人的动作说明。 */
  description: string;
}

/** 从调用方提供的合法动作集合中选择动作所需的输入。 */
export interface ChooseAgentActionInput {
  /** 调用方准备的当前私有视图。 */
  privateView: string;
  /** 只允许返回此列表中的动作。 */
  legalActions: readonly AgentLegalAction[];
  /** 可选的任务补充指令。 */
  instruction?: string;
}

/** 根据明确标记为公开的上下文生成角色发言所需的输入。 */
export interface GenerateAgentSpeechInput {
  /** 调用方提供的人格提示词。 */
  persona: string;
  /** 明确公开的上下文；此函数不接收私有视图。 */
  publicContext: string;
  /** 允许的最大 JavaScript 字符串长度，单位为 UTF-16 代码单元。 */
  maxLength: number;
  /** 可选的发言指令。 */
  instruction?: string;
}

/** 执行普通任务提示词并返回生成文本。 */
export async function runAgentTask(
  agent: AgentSession,
  prompt: string,
  options?: AgentTaskOptions,
): Promise<string> {
  if (!prompt.trim()) throw new TypeError('任务提示词不能为空');
  const { text } = await agent.generate(prompt, options);
  return text;
}

/** 要求 Agent 选择合法动作，并严格校验返回的标识。 */
export async function chooseAgentAction(
  agent: AgentSession,
  input: ChooseAgentActionInput,
  options?: AgentTaskOptions,
): Promise<string> {
  if (!input.privateView.trim()) throw new TypeError('私有视图不能为空');
  if (!input.legalActions.length) throw new TypeError('合法动作列表不能为空');
  const ids = new Set<string>();
  for (const action of input.legalActions) {
    if (!action.id.trim() || !action.description.trim()) throw new TypeError('每个动作都必须提供标识和说明');
    if (ids.has(action.id)) throw new TypeError(`合法动作标识重复：${action.id}`);
    ids.add(action.id);
  }
  const actions = input.legalActions.map(({ id, description }) => `${id}: ${description}`).join('\n');
  const prompt = [
    '请从以下合法动作中恰好选择一个。',
    '只返回所选动作的完整标识，不要解释或添加格式。',
    input.instruction?.trim(),
    `私有视图：\n${input.privateView}`,
    `合法动作：\n${actions}`,
  ].filter(Boolean).join('\n\n');
  const { text } = await agent.generate(prompt, options);
  const selectedId = text.trim();
  if (!ids.has(selectedId)) throw new Error('Agent 返回的标识不在合法动作列表中');
  return selectedId;
}

/** 根据公开上下文生成角色发言，并校验非空和长度。 */
export async function generateAgentSpeech(
  agent: AgentSession,
  input: GenerateAgentSpeechInput,
  options?: AgentTaskOptions,
): Promise<string> {
  if (!input.persona.trim()) throw new TypeError('人格提示词不能为空');
  if (!input.publicContext.trim()) throw new TypeError('公开上下文不能为空');
  if (!Number.isSafeInteger(input.maxLength) || input.maxLength < 1) throw new RangeError('最大长度必须是正安全整数');
  const prompt = [
    '请根据下方公开上下文，按指定人格写一段发言。',
    '只能使用该上下文中的信息，不要声称知道其他内容。只返回发言文本。',
    `人格：\n${input.persona}`,
    input.instruction?.trim(),
    `公开上下文：\n${input.publicContext}`,
    `发言长度不得超过 ${input.maxLength} 个字符。`,
  ].filter(Boolean).join('\n\n');
  const { text } = await agent.generate(prompt, options);
  const speech = text.trim();
  if (!speech) throw new Error('Agent 返回了空发言');
  if (speech.length > input.maxLength) throw new Error('Agent 发言超过最大长度');
  return speech;
}
