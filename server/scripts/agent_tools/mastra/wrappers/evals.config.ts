import { BaseToolConfig } from './common.js';
import type { ScorerConfig } from '@mastra/core/evals';

/** Evals 配置，定义评分标准和模型调用参数。 */
class EvalsConfig extends BaseToolConfig {
  /** 创建配置实例；可通过 `criteria` 指定输出评估维度。 */
  constructor(options: Partial<EvalsConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** 评分时判断模型回答质量的标准。 */
  criteria!: string;

  /**【必填】评分器在 Mastra 中的唯一 ID。 */
  id!: ScorerConfig<string>['id'];
  /**【可选】评分器的展示名称。 */
  name?: ScorerConfig<string>['name'];
  /**【必填】评分器用途说明。 */
  description!: ScorerConfig<string>['description'];
  /**【可选】配置由模型作为评审者执行的评分阶段。 */
  judge?: ScorerConfig<string>['judge'];
  /**【必填】被评分数据的类型；默认按 Agent 输入和输出结构处理。 */
  type!: ScorerConfig<string>['type'];
  /**【可选】创建评分运行前转换输入与输出数据。 */
  prepareRun?: ScorerConfig<string>['prepareRun'];
}

export { EvalsConfig };
