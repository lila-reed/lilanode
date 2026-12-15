import type { Codex, CodexOptions, Thread, ThreadOptions } from '@openai/codex-sdk';

/** 原生 SDK 连接选项，业务凭据只在服务端解析。 */
export type CodexClientOptions = CodexOptions;

/** 打开本地 Codex 会话所需的配置。 */
export interface CodexThreadOptions {
  /** SDK 实例的连接、进程环境与 CLI 配置。 */
  client?: CodexClientOptions;
  /** 模型、工作目录、沙箱等原生线程选项。 */
  thread?: ThreadOptions;
  /** 上次取得的 thread.id，省略时新建会话。 */
  threadId?: string;
}

/** 非交互任务默认只读，调用方可按工作区授权显式覆盖。 */
const DEFAULT_THREAD_OPTIONS = {
  sandboxMode: 'read-only',
  approvalPolicy: 'never',
} as const satisfies ThreadOptions;

/** 动态加载仅提供 ESM 入口的 SDK，兼容服务端的 tsx/cjs 启动方式。 */
export async function createCodex(options: CodexClientOptions = {}): Promise<Codex> {
  if (options.apiKey !== undefined && !options.apiKey.trim()) throw new Error('Codex apiKey 不能为空');
  const { Codex } = await import('@openai/codex-sdk');
  return new Codex(options);
}

/** 创建或恢复原生线程，调用方可复用它执行多轮 run 或 runStreamed。 */
export async function openCodexThread(options: CodexThreadOptions = {}): Promise<Thread> {
  const { client, thread } = options;
  const threadId = options.threadId?.trim();
  if (threadId !== undefined && (!threadId || threadId.startsWith('-'))) {
    throw new Error('Codex threadId 不能为空或 CLI 选项');
  }
  const codex = await createCodex(client);
  const settings = {
    ...thread,
    sandboxMode: thread?.sandboxMode ?? DEFAULT_THREAD_OPTIONS.sandboxMode,
    approvalPolicy: thread?.approvalPolicy ?? DEFAULT_THREAD_OPTIONS.approvalPolicy,
  };
  return threadId === undefined ? codex.startThread(settings) : codex.resumeThread(threadId, settings);
}
