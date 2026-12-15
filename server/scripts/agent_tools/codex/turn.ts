import type { Input, RunResult, Thread, ThreadEvent, TurnOptions, Usage } from '@openai/codex-sdk';
import { openCodexThread, type CodexThreadOptions } from './client.js';

/** 单轮调用选项，事件回调与结果汇总共用同一次 CLI 调用。 */
export interface CodexTurnOptions {
  /** 原生回合选项，包括 JSON Schema 和 AbortSignal。 */
  turn?: TurnOptions;
  /** 按到达顺序等待回调完成，回调抛错时关闭事件流并向上传递异常。 */
  onEvent?: (event: ThreadEvent) => void | Promise<void>;
}

/** 一次性调用可以同时给出客户端、线程和回合配置。 */
export type CodexRunOptions = CodexThreadOptions & CodexTurnOptions;

/** 保留 SDK 的 items、finalResponse 和 usage，附上可恢复的会话编号。 */
export interface CodexRunResult extends RunResult {
  /** 由 CLI 的 thread.started 事件确定，下一轮可传给 openCodexThread 或 runCodex。 */
  threadId: string;
  /** 原样保留 turn.completed 的统计，恢复会话时可能包含此前回合的用量。 */
  usage: Usage;
}

/** 拒绝没有有效提示或图片的输入，避免 SDK 忽略未知条目后启动空任务。 */
function validateInput(input: Input): void {
  if (typeof input === 'string' && input.trim()) return;
  if (Array.isArray(input) && input.length && input.every(item => {
    const value = item?.type === 'text' ? item.text : item?.type === 'local_image' ? item.path : undefined;
    return typeof value === 'string' && value.trim().length > 0;
  })) return;
  throw new TypeError('Codex 输入应为非空文本或有效的 text / local_image 数组');
}

/** 在已有线程上执行一轮，按 SDK run 的规则汇总已完成条目与最后一条回复。 */
export async function runCodexTurn(
  thread: Pick<Thread, 'id' | 'runStreamed'>,
  input: Input,
  { turn, onEvent }: CodexTurnOptions = {},
): Promise<CodexRunResult> {
  validateInput(input);
  turn?.signal?.throwIfAborted();
  const { events } = await thread.runStreamed(input, turn);
  const items: RunResult['items'] = [];
  let finalResponse = '';
  let usage: RunResult['usage'] = null;
  let lastError: string | undefined;
  for await (const event of events) {
    await onEvent?.(event);
    switch (event.type) {
      case 'item.completed':
        items.push(event.item);
        if (event.item.type === 'agent_message') finalResponse = event.item.text;
        break;
      case 'turn.completed':
        usage = event.usage;
        break;
      case 'turn.failed':
        throw new Error(event.error.message);
      case 'error':
        // CLI 重连时也会发送 error，以回合终态为准。
        lastError = event.message;
        break;
    }
  }
  if (!usage) throw new Error(lastError ?? 'Codex 事件流未返回 turn.completed');
  if (!thread.id) throw new Error('Codex 未返回线程 ID');
  return { threadId: thread.id, items, finalResponse, usage };
}

/** 一次性开始或恢复会话并执行一轮，无需自行持有 SDK 实例。 */
export async function runCodex(input: Input, options: CodexRunOptions = {}): Promise<CodexRunResult> {
  const thread = await openCodexThread(options);
  return runCodexTurn(thread, input, options);
}
