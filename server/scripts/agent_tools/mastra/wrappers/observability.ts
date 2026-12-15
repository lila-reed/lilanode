import { CHAT_ROLE, chatCompletion } from './common.js';
import type { ObservabilityConfig } from './observability.config.js';

/** 生成模型回复并记录耗时、成功状态，完成后调用配置的 trace 回调。 */
async function tracedGenerate(config: ObservabilityConfig, prompt: string): Promise<string> {
  if (!config.instructions) throw new Error('Observability instructions are required');
  const start = Date.now();
  let ok = false;
  try {
    const result = await chatCompletion(config, [
      { role: CHAT_ROLE.system, content: config.instructions },
      { role: CHAT_ROLE.user, content: prompt },
    ]);
    ok = true;
    return result;
  } finally {
    config.onTrace?.({ name: 'mastra.generate', durationMs: Date.now() - start, ok });
  }
}

export { tracedGenerate };
