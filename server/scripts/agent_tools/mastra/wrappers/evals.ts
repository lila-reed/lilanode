import { CHAT_ROLE, chatCompletion } from './common.js';
import type { EvalsConfig } from './evals.config.js';
import { renderAgentText } from '../agent_text.js';
import { WRAPPER_PROMPTS } from './prompts.js';

/** 模型评分结果，分数范围为 0 到 1。 */
interface EvaluationResult {
  /** 对输出质量的归一化评分，范围为 0 到 1。 */
  score: number;

  /** 评分模型给出的理由。 */
  reason: string;
}

/** 按评分标准评估一条输出，返回 0 到 1 的分数及评分理由。 */
async function evaluateResponse(config: EvalsConfig, input: string, output: string): Promise<EvaluationResult> {
  if (!config.criteria) throw new Error('Evaluation criteria are required');
  const text = await chatCompletion(config, [
    { role: CHAT_ROLE.system, content: renderAgentText(WRAPPER_PROMPTS.evaluator.system, { criteria: config.criteria }) },
    { role: CHAT_ROLE.user, content: renderAgentText(WRAPPER_PROMPTS.evaluator.user, { input, output }) },
  ]);

  const value = JSON.parse(text) as { score?: number; reason?: string };
  if (typeof value.score !== 'number' || value.score < 0 || value.score > 1) {
    throw new Error('Evaluator returned an invalid score');
  }

  if (typeof value.reason !== 'string') throw new Error('Evaluator returned no reason');
  return { score: value.score, reason: value.reason };
}

/** 创建原生 Mastra scorer，用于检查 Agent 是否生成了非空结果。 */
async function createMastraPresenceScorer(config: EvalsConfig, options: Record<string, unknown> = {}) {
  const { createScorer } = await import('@mastra/core/evals');
  if (!config.id || !config.description || !config.type) throw new Error('Scorer id, description and type are required');
  return createScorer({ ...options, ...config }).generateScore(({ run }) => run.output.length > 0 ? 1 : 0);
}

export { createMastraPresenceScorer, evaluateResponse };
export type { EvaluationResult };
