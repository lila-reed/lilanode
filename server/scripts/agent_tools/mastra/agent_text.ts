import { z } from 'zod';

/** 配置模板中的变量名，例如 {{matchesPerTest}}。 */
const PLACEHOLDER_PATTERN = /\{\{([^{}]*)\}\}/g;

/** 校验模板包含所需的动态字段，并拒绝无法渲染的变量名。 */
function agentTextTemplate(...fields: string[]) {
  return z.string().min(1).refine((template) => {
    const placeholders = new Set(Array.from(template.matchAll(PLACEHOLDER_PATTERN), ([, name]) => name));
    return placeholders.size === fields.length && fields.every((field) => placeholders.has(field));
  }, `模板需要且只能使用这些变量：${fields.join(', ')}`);
}

/** 一次性代入运行数据，保留数据中原有的占位符与特殊字符。 */
function renderAgentText(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(PLACEHOLDER_PATTERN, (_, name: string) => {
    if (!Object.hasOwn(values, name)) throw new Error(`未提供模板变量 ${name}`);
    return String(values[name]);
  });
}

export { agentTextTemplate, renderAgentText };
