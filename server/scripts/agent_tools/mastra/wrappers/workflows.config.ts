import { BaseToolConfig } from './common.js';
import type { CreateWorkflowParams, StepParams } from '@mastra/core/workflows';

/** Workflow 配置，描述工作流 ID、步骤指令以及模型连接信息。 */
class WorkflowsConfig extends BaseToolConfig {
  /** 创建配置实例；步骤按数组顺序依次执行。 */
  constructor(options: Partial<WorkflowsConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /**【必填】工作流注册 ID。 */
  id!: string;

  /**【可选】工作流用途说明，供注册和追踪时展示。 */
  description?: CreateWorkflowParams['description'];
  /**【可选】附加到工作流实例的自定义元数据。 */
  metadata?: CreateWorkflowParams['metadata'];
  /**【可选】Mastra 实例；提供后工作流可使用该实例的依赖。 */
  mastra?: CreateWorkflowParams['mastra'];
  /**【可选】工作流状态的校验 Schema。 */
  stateSchema?: CreateWorkflowParams['stateSchema'];
  /**【可选】工作流请求上下文的校验 Schema。 */
  requestContextSchema?: CreateWorkflowParams['requestContextSchema'];
  /**【可选】指定工作流执行引擎。 */
  executionEngine?: CreateWorkflowParams['executionEngine'];
  /**【可选】工作流步骤失败时使用的重试配置。 */
  retryConfig?: CreateWorkflowParams['retryConfig'];
  /**【可选】原生 Mastra 工作流步骤；与本封装生成的步骤串接。 */
  nativeSteps?: CreateWorkflowParams['steps'];
  /**【可选】Mastra 工作流运行时选项。 */
  workflowOptions?: CreateWorkflowParams['options'];
  /**【可选】工作流类型标记。 */
  type?: CreateWorkflowParams['type'];
  /**【可选】工作流的计划执行配置。 */
  schedule?: CreateWorkflowParams['schedule'];
  /**【可选】Mastra 在创建步骤时显示的说明。 */
  stepDescription?: StepParams<string, any, any, any>['description'];
  /**【可选】步骤失败后的重试次数。 */
  stepRetries?: StepParams<string, any, any, any>['retries'];
  /**【可选】针对该步骤运行的评分器集合。 */
  stepScorers?: StepParams<string, any, any, any>['scorers'];
  /**【可选】附加到步骤上的自定义元数据。 */
  stepMetadata?: StepParams<string, any, any, any>['metadata'];

  /** 执行每个步骤时传给模型的系统指令。 */
  instructions!: string;

  /** 按顺序运行的步骤说明；为空时执行一个默认回复步骤。 */
  steps!: string[];
}

export { WorkflowsConfig };
