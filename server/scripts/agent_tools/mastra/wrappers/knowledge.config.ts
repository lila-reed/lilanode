import { BaseToolConfig } from './common.js';
import type { KnowledgeConfig as MastraKnowledgeConfig } from '@mastra/core/knowledge';

/** Knowledge 配置，包含待检索文档、返回数量和回答指令。 */
class KnowledgeConfig extends BaseToolConfig {
  /** 创建配置实例；文档数组中的 `id` 用于标识上下文来源。 */
  constructor(options: Partial<KnowledgeConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /**【必填】Knowledge 作用域声明；空对象表示不声明任何 scope。 */
  scopes!: MastraKnowledgeConfig['scopes'];
  /**【可选】知识库 ID。 */
  id?: MastraKnowledgeConfig['id'];
  /**【可选】知识库展示名称。 */
  name?: MastraKnowledgeConfig['name'];
  /**【可选】附加给 Agent 的知识库用途说明。 */
  description?: MastraKnowledgeConfig['description'];
  /**【可选】提供知识库持久化能力的组合存储。 */
  storage?: MastraKnowledgeConfig['storage'];
  /**【可选】用于语义检索和内容嵌入的向量存储。 */
  vector?: MastraKnowledgeConfig['vector'];
  /**【可选】生成向量时使用的嵌入模型。 */
  embedder?: MastraKnowledgeConfig['embedder'];
  /**【可选】传给嵌入模型的参数。 */
  embedderOptions?: MastraKnowledgeConfig['embedderOptions'];
  /**【可选】为关联 Agent 开启知识搜索、读取或写入工具。 */
  tools?: MastraKnowledgeConfig['tools'];
  /**【可选】每轮对话附带的固定页面及知识库 pin 工具配置。 */
  pinnedContext?: MastraKnowledgeConfig['pinnedContext'];
  /**【可选】Mastra 为 Agent 注入知识库工具时附带的使用说明。 */
  instructions!: MastraKnowledgeConfig['instructions'];
  /**【可选】可从外部数据源导入知识的 importer 集合。 */
  importers?: MastraKnowledgeConfig['importers'];

  /** 可检索的文档列表，每项包含来源 ID 和文本内容。 */
  documents!: Array<{ id: string; text: string }>;

  /** 最多带入提示词的匹配文档数。 */
  topK!: number;
}

export { KnowledgeConfig };
