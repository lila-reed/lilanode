import { CHAT_ROLE, chatCompletion } from './common.js';
import type { SkillsConfig } from './skills.config.js';
import { renderAgentText } from '../agent_text.js';
import { WRAPPER_PROMPTS } from './prompts.js';

/** 将选定技能说明合并进系统提示，再根据提示生成回复。 */
async function runWithSkills(config: SkillsConfig, prompt: string, skillNames?: string[]): Promise<string> {
  if (!config.baseInstructions) throw new Error('Skills baseInstructions are required');
  if (!Array.isArray(config.skills)) throw new Error('Skills list is required');
  if (config.skills.some(skill => !skill.name || !skill.instructions)) {
    throw new Error('Every skill must provide a name and instructions');
  }
  const skills = config.skills.filter(s => !skillNames || skillNames.includes(s.name));
  const skillInstructions = skills.map(({ name, instructions }) => renderAgentText(WRAPPER_PROMPTS.skill, { name, instructions }));
  const instructions = [config.baseInstructions, ...skillInstructions].join('\n');
  return chatCompletion(config, [{ role: CHAT_ROLE.system, content: instructions }, { role: CHAT_ROLE.user, content: prompt }]);
}

/** 将配置转换为 Mastra 原生 inline skills，可传入 Agent 的 skills 选项。 */
async function createMastraSkills(config: SkillsConfig) {
  const { createSkill } = await import('@mastra/core/skills');
  if (!Array.isArray(config.skills) || config.skills.length === 0) throw new Error('At least one skill is required');
  return config.skills.map(skill => {
    if (!skill.name || !skill.instructions || !skill.description) {
      throw new Error('Every skill must provide a name, instructions and description');
    }
    return createSkill({ ...skill });
  });
}

export { createMastraSkills, runWithSkills };
