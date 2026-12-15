import { BaseToolConfig } from './common.js';
import { AgentsConfig } from './agents.config.js';

/** Subagents 配置，定义 supervisor、专家 Agent 及结果汇总指令。 */
class SubagentsConfig extends BaseToolConfig {
  /** 创建配置实例；每个专家项由唯一 id 和专属 instructions 构成。 */
  constructor(options: Partial<SubagentsConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** Supervisor 的完整 Mastra Agent 配置；必须显式提供 ID、名称、指令和模型。 */
  supervisorAgent!: AgentsConfig;

  /** 专家 Agent 列表；每个对象可填写 AgentsConfig 中的任意原生 Agent 字段。 */
  agents!: Array<Pick<AgentsConfig, 'id' | 'name' | 'instructions' | 'model'> & Partial<Omit<AgentsConfig, 'id' | 'name' | 'instructions' | 'model'>>>;

  /** 将并行专家结果整合为最终回答时使用的指令。 */
  synthesisInstructions!: string;
}

export { SubagentsConfig };
