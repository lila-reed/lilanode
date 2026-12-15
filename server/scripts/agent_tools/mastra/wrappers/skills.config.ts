import { BaseToolConfig } from './common.js';
import type { InlineSkillInput } from '@mastra/core/skills';

/** Skills 配置，包含技能指令及基础 Agent 指令。 */
class SkillsConfig extends BaseToolConfig {
  /** 创建配置实例；运行时可用 skillNames 选择要启用的技能。 */
  constructor(options: Partial<SkillsConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** 可供 Agent 选择的技能，每项由名称和使用说明组成。 */
  skills!: InlineSkillInput[];

  /** 除技能说明外始终生效的基础指令。 */
  baseInstructions!: string;
}

export { SkillsConfig };
