import type { SandboxConfig } from './sandbox.config.js';

/** 使用配置的沙箱运行时代码；未设置 runtime 时会抛出错误。 */
async function executeInSandbox(config: Pick<SandboxConfig, 'runtime' | 'options' | 'timeoutMs'>, code: string): Promise<unknown> {
  if (!config.runtime) throw new Error('Configure a Mastra sandbox runtime adapter before executing code');
  if (!Number.isFinite(config.timeoutMs) || config.timeoutMs <= 0) throw new Error('Sandbox timeoutMs must be a positive number');
  return config.runtime.execute(code, { ...config.options, timeout: config.timeoutMs });
}

/** 创建带 LocalSandbox 的 Mastra Workspace；该后端在应用宿主机上执行命令。 */
async function createMastraWorkspace(
  config: SandboxConfig,
  options: Record<string, unknown> = {},
) {
  const { LocalSandbox, Workspace } = await import('@mastra/core/workspace');
  const {
    runtime,
    timeoutMs,
    workingDirectory,
    options: executionOptions,
    sandboxOptions,
    ...workspaceConfig
  } = config;
  void runtime;
  void timeoutMs;
  void executionOptions;
  if (!config.sandbox && !workingDirectory?.trim()) throw new Error('Sandbox workingDirectory is required when no sandbox is provided');
  if (!config.sandbox && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) throw new Error('Sandbox timeoutMs must be a positive number');
  return new Workspace({
    ...options,
    ...workspaceConfig,
    sandbox: config.sandbox ?? new LocalSandbox({ workingDirectory, ...sandboxOptions }),
  });
}

export { createMastraWorkspace, executeInSandbox };
