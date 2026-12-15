import type { LocalSandboxOptions, WorkspaceConfig } from '@mastra/core/workspace';

/** 隔离执行环境适配器；实际实现由 LocalSandbox、云沙箱等后端提供。 */
interface SandboxRuntime {
  /** 在沙箱中执行代码，并返回后端定义的执行结果。 */
  execute(code: string, options?: Record<string, unknown>): Promise<unknown>;
}

/** 沙箱配置，包含执行超时、工作目录和后端特定选项。 */
class SandboxConfig {
  /** 创建配置实例；例如设置 `workingDirectory: './agent-workspace'`。 */
  constructor(options: Partial<SandboxConfig> = {}) {
    Object.assign(this, options);
  }

  /** 沙箱执行超时，单位毫秒。 */
  timeoutMs!: number;

  /** 创建 LocalSandbox 时使用的工作目录。 */
  workingDirectory!: string;

  /** 可注入的实际执行后端。 */
  runtime?: SandboxRuntime;

  /** 传递给执行后端的其他参数。 */
  options!: Record<string, unknown>;

  /**【可选】Mastra Workspace 的唯一 ID。 */
  id?: WorkspaceConfig['id'];
  /**【可选】Mastra Workspace 的展示名称。 */
  name?: WorkspaceConfig['name'];
  /**【可选】Workspace 使用的文件系统或动态文件系统解析器。 */
  filesystem?: WorkspaceConfig['filesystem'];
  /**【可选】Workspace 使用的沙箱；未设置时创建 LocalSandbox。 */
  sandbox?: WorkspaceConfig['sandbox'];
  /**【可选】动态沙箱生成 Workspace 指令时使用的处理方式。 */
  instructions?: WorkspaceConfig['instructions'];
  /**【可选】为动态沙箱 workspace 提供稳定缓存键的回调。 */
  sandboxCacheKey?: WorkspaceConfig['sandboxCacheKey'];
  /**【可选】将多个文件系统挂载到 Workspace 的不同路径。 */
  mounts?: WorkspaceConfig['mounts'];
  /**【可选】自定义文件系统挂载过程的回调。 */
  onMount?: WorkspaceConfig['onMount'];
  /**【可选】Workspace 使用的浏览器实例。 */
  browser?: WorkspaceConfig['browser'];
  /**【可选】用于语义搜索的向量存储。 */
  vectorStore?: WorkspaceConfig['vectorStore'];
  /**【可选】为 Workspace 文件生成向量的嵌入函数。 */
  embedder?: WorkspaceConfig['embedder'];
  /**【可选】启用或配置 BM25 关键词检索。 */
  bm25?: WorkspaceConfig['bm25'];
  /**【可选】向量或混合检索索引名称。 */
  searchIndexName?: WorkspaceConfig['searchIndexName'];
  /**【可选】Workspace 初始化时自动建立索引的路径。 */
  autoIndexPaths?: WorkspaceConfig['autoIndexPaths'];
  /**【可选】Workspace 中可供 Agent 发现的技能解析器。 */
  skills?: WorkspaceConfig['skills'];
  /**【可选】Workspace 技能来源及其解析设置。 */
  skillSource?: WorkspaceConfig['skillSource'];
  /**【可选】是否检查技能文件修改时间并刷新缓存。 */
  checkSkillFileMtime?: WorkspaceConfig['checkSkillFileMtime'];
  /**【可选】启用并配置语言服务器协议支持。 */
  lsp?: WorkspaceConfig['lsp'];
  /**【可选】配置 Workspace 提供给 Agent 的工具集合。 */
  tools?: WorkspaceConfig['tools'];
  /**【可选】是否在文件变化时自动同步搜索索引。 */
  autoSync?: WorkspaceConfig['autoSync'];
  /**【可选】Workspace 文件及命令操作的超时时间。 */
  operationTimeout?: WorkspaceConfig['operationTimeout'];
  /**【可选】LocalSandbox 的完整原生配置，如环境变量、隔离和 checkpoint。 */
  sandboxOptions?: Partial<LocalSandboxOptions>;
}

export { SandboxConfig };
export type { SandboxRuntime };

