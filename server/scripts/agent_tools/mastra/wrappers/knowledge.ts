import { CHAT_ROLE, chatCompletion } from './common.js';
import type { KnowledgeConfig } from './knowledge.config.js';
import { renderAgentText } from '../agent_text.js';
import { WRAPPER_PROMPTS } from './prompts.js';

/** 从配置文档中选出与问题词语匹配的片段，并据此生成答案。 */
async function queryKnowledge(config: KnowledgeConfig, question: string): Promise<string> {
  if (!config.instructions) throw new Error('Knowledge instructions are required');
  if (!Number.isInteger(config.topK) || config.topK < 1) throw new Error('Knowledge topK must be a positive integer');
  if (!config.documents?.length) throw new Error('At least one knowledge document is required');
  if (config.documents.some(document => !document.id || !document.text)) {
    throw new Error('Every knowledge document must provide an id and non-empty text');
  }
  const terms = new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const docs = config.documents
    .map(d => ({
      ...d,
      score: [...terms].filter(term => d.text.toLowerCase().includes(term)).length,
    }))
    .sort((a, b) => b.score - a.score).slice(0, Math.max(1, config.topK));
  if (docs.length === 0 || docs[0].score === 0) throw new Error('No knowledge document matches the question');
  const context = docs.map(({ id, text }) => renderAgentText(WRAPPER_PROMPTS.knowledge.document, { id, text })).join('\n');
  const instructions = String(config.instructions);
  return chatCompletion(config, [
    { role: CHAT_ROLE.system, content: renderAgentText(WRAPPER_PROMPTS.knowledge.system, { instructions, context }) },
    { role: CHAT_ROLE.user, content: question },
  ]);
}

/** 使用宿主提供的 storage 与 scope 声明创建原生 Mastra Knowledge。 */
async function createMastraKnowledge(config: KnowledgeConfig, options: Record<string, unknown> = {}) {
  const { Knowledge } = await import('@mastra/core/knowledge');
  if (!config.scopes) throw new Error('Knowledge scopes are required');
  return new Knowledge({ ...options, ...config });
}

export { createMastraKnowledge, queryKnowledge };
