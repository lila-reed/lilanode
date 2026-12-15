import { BaseToolConfig } from './common.js';
import type { AgentControllerConfig } from '@mastra/core/harness';

/** Harness 配置，描述长期任务目标、轮次上限和 Agent 行为。 */
class HarnessConfig extends BaseToolConfig {
  /** 创建配置实例；`goal` 是默认执行目标。 */
  constructor(options: Partial<HarnessConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** 默认要持续推进的目标；运行时也可传入其他 task 覆盖它。 */
  goal!: string;

  /** 提示 Harness 预计可用的最大工作轮数。 */
  maxTurns!: number;

  /**【可选】控制器及各模式 Agent 共用的系统指令。 */
  instructions!: string;

  /**【必填】Mastra AgentController 在实例中的唯一 ID。 */
  id!: AgentControllerConfig['id'];
  /**【必填】该控制器可使用的工作模式。 */
  modes!: AgentControllerConfig['modes'];
  /**【可选】区分控制器会话所属用户或资源的 ID。 */
  resourceId?: AgentControllerConfig['resourceId'];
  /**【可选】保存会话、消息和状态的 storage 后端。 */
  storage?: AgentControllerConfig['storage'];
  /**【可选】控制器内部 Mastra 实例的后台任务配置。 */
  backgroundTasks?: AgentControllerConfig['backgroundTasks'];
  /**【可选】控制器状态的校验 Schema。 */
  stateSchema?: AgentControllerConfig['stateSchema'];
  /**【可选】符合状态 Schema 的初始状态值。 */
  initialState?: AgentControllerConfig['initialState'];
  /**【可选】所有模式共用的记忆实例或动态记忆解析器。 */
  memory?: AgentControllerConfig['memory'];
  /**【可选】控制器使用的基础 Agent。 */
  agent?: AgentControllerConfig['agent'];
  /**【可选】在消息平台中运行控制器时使用的通道适配器。 */
  channels?: AgentControllerConfig['channels'];
  /**【可选】会话没有已保存模式时使用的默认模式 ID。 */
  defaultModeId?: AgentControllerConfig['defaultModeId'];
  /**【可选】所有模式都可以调用的工具集合。 */
  tools?: AgentControllerConfig['tools'];
  /**【可选】控制器可用的工作区或动态工作区解析器。 */
  workspace?: AgentControllerConfig['workspace'];
  /**【可选】控制器可用的浏览器或动态浏览器解析器。 */
  browser?: AgentControllerConfig['browser'];
  /**【可选】控制器初始化时启动的周期任务。 */
  intervalHandlers?: AgentControllerConfig['intervalHandlers'];
  /**【可选】生成线程和模式运行 ID 的函数。 */
  idGenerator?: AgentControllerConfig['idGenerator'];
  /**【可选】提供模型使用次数统计的回调。 */
  modelUseCountProvider?: AgentControllerConfig['modelUseCountProvider'];
  /**【可选】模型切换时记录使用次数的回调。 */
  modelUseCountTracker?: AgentControllerConfig['modelUseCountTracker'];
  /**【可选】由控制器内置 subagent 工具调用的专家 Agent。 */
  subagents?: AgentControllerConfig['subagents'];
  /**【可选】按当前请求解析 subagent 的模型。 */
  resolveSubagentModel?: AgentControllerConfig['resolveSubagentModel'];
  /**【可选】控制器内部 Mastra 实例使用的模型网关。 */
  gateways?: AgentControllerConfig['gateways'];
  /**【可选】观察性记忆的默认模型和触发阈值。 */
  omConfig?: AgentControllerConfig['omConfig'];
  /**【可选】从控制器内置工具集中禁用的工具 ID。 */
  disableBuiltinTools?: AgentControllerConfig['disableBuiltinTools'];
  /**【可选】将工具名映射为权限类别的函数。 */
  toolCategoryResolver?: AgentControllerConfig['toolCategoryResolver'];
  /**【可选】控制器及模式 Agent 共用的发布订阅实现。 */
  pubsub?: AgentControllerConfig['pubsub'];
  /**【可选】创建或切换线程时使用的线程锁回调。 */
  threadLock?: AgentControllerConfig['threadLock'];
  /**【可选】控制器内置 Mastra 实例的观测、评分和反馈入口。 */
  observability?: AgentControllerConfig['observability'];
}

export { HarnessConfig };
