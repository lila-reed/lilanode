import { CHAT_ROLE, chatCompletion } from './common.js';
import type { ClassifierConfig } from './classifier.config.js';
import { renderAgentText } from '../agent_text.js';
import { WRAPPER_PROMPTS } from './prompts.js';

/** Mastra 分类题目的协议类型。 */
const CLASSIFIER_CHOICE_TYPE = 'choice';

/** 文本分类结果，包含命中的类别和模型给出的理由。 */
interface ClassificationResult {
  /** 命中的类别，必定来自配置中的 categories。 */
  category: string;

  /** 模型选择该类别的简要理由。 */
  explanation: string;
}

/**
 * 使用配置中的类别对输入分类，并返回类别及简短说明。
 * 例如类别为 `['question', 'other']` 时，结果只会采用其中一个类别。
 */
async function classify(config: ClassifierConfig, input: string): Promise<ClassificationResult> {
  if (!config.instructions) throw new Error('Classifier instructions are required');
  if (!config.categories?.length) throw new Error('At least one category is required');
  const text = await chatCompletion(config, [
    {
      role: CHAT_ROLE.system,
      content: renderAgentText(WRAPPER_PROMPTS.classifier, {
        instructions: config.instructions,
        categories: config.categories.join(', '),
      }),
    },
    { role: CHAT_ROLE.user, content: input },
  ]);
  const parsed = JSON.parse(text) as { category?: string; explanation?: string };
  if (!parsed.category || !config.categories.includes(parsed.category)) {
    throw new Error('Classifier returned an unknown category');
  }
  if (typeof parsed.explanation !== 'string') throw new Error('Classifier returned no explanation');
  return { category: parsed.category, explanation: parsed.explanation };
}

/** 创建原生 Mastra Classifier；decisionModel 由宿主的模型 provider 提供。 */
async function createMastraClassifier(
  config: ClassifierConfig,
  options: Record<string, unknown> = {},
) {
  const { Classifier } = await import('@mastra/core/classifier');
  if (!config.id) throw new Error('Classifier id is required');
  if (!config.decisionModel) throw new Error('Mastra Classifier requires decisionModel in ClassifierConfig');
  const criteria = Object.fromEntries(config.categories.map(category => [category, category]));
  return new Classifier({
    ...options,
    ...config,
    model: config.decisionModel,
    questions: config.questions ?? { category: { type: CLASSIFIER_CHOICE_TYPE, instructions: config.instructions, criteria } },
  });
}

export { classify, createMastraClassifier };
export type { ClassificationResult };
