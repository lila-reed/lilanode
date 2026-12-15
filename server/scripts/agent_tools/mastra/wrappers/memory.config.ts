import { BaseToolConfig } from './common.js';
import type { Memory } from '@mastra/memory';

type MastraMemoryConfig = NonNullable<ConstructorParameters<typeof Memory>[0]>;

/** Memory 配置，控制模型指令及每次调用带入的历史消息数量。 */
class MemoryConfig extends BaseToolConfig {
  /** 创建配置实例；例如将 `maxHistory` 设为 6 以限制上下文长度。 */
  constructor(options: Partial<MemoryConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** 提醒模型参考输入的对话历史。 */
  instructions!: string;

  /** 每次模型调用最多保留的最近消息数量。 */
  maxHistory!: number;

  /**【可选】持久化对话线程、消息和工作记忆的存储后端。 */
  storage?: MastraMemoryConfig['storage'];
  /**【可选】启用对话历史、语义检索和工作记忆的行为选项。 */
  options?: MastraMemoryConfig['options'];
  /**【可选】提供语义回忆能力的向量数据库；设为 false 可禁用。 */
  vector?: MastraMemoryConfig['vector'];
  /**【可选】将消息转换为向量的嵌入模型。 */
  embedder?: MastraMemoryConfig['embedder'];
  /**【可选】传给嵌入模型的 provider 参数。 */
  embedderOptions?: MastraMemoryConfig['embedderOptions'];
  /**【可选】嵌入模型的向量维度，可避免启动时探测维度。 */
  embeddingDimension?: MastraMemoryConfig['embeddingDimension'];
  /**【可选】处理记忆输入、输出或错误的处理器。 */
  processors?: MastraMemoryConfig['processors'];
}

export { MemoryConfig };
