import { BaseToolConfig } from './common.js';
import type { ClassifierModel, ClassifierQuestions } from '@mastra/core/classifier';

/** 分类器配置，提供候选类别及指导模型判定的说明。 */
class ClassifierConfig extends BaseToolConfig {
  /** 创建配置实例；例如 `{ categories: ['question', 'other'] }`。 */
  constructor(options: Partial<ClassifierConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** 可选分类标签；模型只能从这些类别中选择。 */
  categories!: string[];

  /** 指导模型如何区分各个类别。 */
  instructions!: string;

  /**【必填】原生 Mastra Classifier 的唯一 ID。 */
  id!: string;
  /**【必填】Mastra 用于做分类决策的模型；创建原生 Classifier 时必须提供。 */
  decisionModel?: ClassifierModel;
  /**【可选】原生分类问题集合；未提供时按 categories 生成单个分类问题。 */
  questions?: ClassifierQuestions;
}

export { ClassifierConfig };
