import { CHAT_ROLE, chatCompletion } from './common.js';
import type { WorkflowsConfig } from './workflows.config.js';
import type { ModelConnectionConfig } from './common.js';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { renderAgentText } from '../agent_text.js';
import { WRAPPER_PROMPTS } from './prompts.js';

/** 原生工作流中执行配置步骤的固定节点 ID。 */
const CONFIGURED_STEPS_ID = 'run-configured-steps';

type WorkflowRunConfig = ModelConnectionConfig & Pick<WorkflowsConfig, 'instructions' | 'steps'>;

/** 按配置顺序执行各工作步骤，返回每一步的模型输出。 */
async function runWorkflow(config: WorkflowRunConfig, input: string): Promise<string[]> {
  if (!config.instructions) throw new Error('Workflow instructions are required');
  if (!config.steps?.length) throw new Error('At least one workflow step is required');
  const steps = config.steps;
  if (steps.some(step => !step.trim())) throw new Error('Workflow steps must not be empty');
  const output: string[] = [];
  let current = input;
  for (const step of steps) {
    current = await chatCompletion(config, [
      { role: CHAT_ROLE.system, content: config.instructions },
      { role: CHAT_ROLE.user, content: renderAgentText(WRAPPER_PROMPTS.workflow, { step, input: current }) },
    ]);
    output.push(current);
  }
  return output;
}

/** 创建带输入、输出校验 schema 的原生 Mastra Workflow。 */
function createMastraWorkflow(
  config: WorkflowsConfig,
  options: Record<string, unknown> = {},
) {
  if (!config.id) throw new Error('Workflow id is required');
  const step = createStep({
    id: CONFIGURED_STEPS_ID,
    description: config.stepDescription,
    retries: config.stepRetries,
    scorers: config.stepScorers,
    metadata: config.stepMetadata,
    inputSchema: z.object({ message: z.string() }),
    outputSchema: z.object({ result: z.string() }),
    execute: async ({ inputData }) => {
      const results = await runWorkflow(config, inputData.message);
      const result = results.at(-1);
      if (result === undefined) throw new Error('Workflow produced no step result');
      return { result };
    },
  });
  const {
    instructions,
    steps,
    stepDescription,
    stepRetries,
    stepScorers,
    stepMetadata,
    nativeSteps,
    workflowOptions,
    ...workflowConfig
  } = config;
  void instructions;
  void steps;
  void stepDescription;
  void stepRetries;
  void stepScorers;
  void stepMetadata;
  return createWorkflow({
    ...options,
    ...workflowConfig,
    steps: nativeSteps,
    options: workflowOptions,
    inputSchema: z.object({ message: z.string() }),
    outputSchema: z.object({ result: z.string() }),
  }).then(step).commit();
}

export { createMastraWorkflow, runWorkflow };
