import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { AGENT_RUNTIME } from '../../contracts/agent_protocol.js';
import { AGENT_ID_PATTERN, MILLISECONDS_PER_SECOND, UNLIMITED_AGENT_LIMIT, UTF8_ENCODING } from './agent_constants.js';
import { agentTextTemplate } from './agent_text.js';

/** Agent 目录的默认配置文件。 */
const AGENT_CONFIG_URL = new URL('../../../config/agents/runtime.json', import.meta.url);
const SKILL_CONFIG_PATH = './skills.json';
const TOOL_CONFIG_PATH = './tools.json';
const GAME_CONFIG_DIRECTORY = './games/';
const JSON_OBJECT_TYPE = 'object';
const DEFAULT_MATCHES_PER_TEST = 8;
const ID_SCHEMA = z.string().regex(AGENT_ID_PATTERN);
const TEXT_SCHEMA = z.string().trim().min(1);
const REFERENCES_SCHEMA = z.array(ID_SCHEMA).refine((ids) => new Set(ids).size === ids.length, '引用不能重复');
const INSTRUCTION_REFERENCES_SCHEMA = REFERENCES_SCHEMA.refine((ids) => ids.length > 0, '至少指定一段指令');
const PROVIDER_OPTIONS_SCHEMA = z.record(ID_SCHEMA, z.record(z.string(), z.json()));

/** 供工具和请求上下文使用的对象型 JSON Schema。 */
const JSON_OBJECT_SCHEMA = z.looseObject({ type: z.literal(JSON_OBJECT_TYPE) });
/** Agent 配置中的模型选择，连接信息由 llms.json 提供。 */
const MODEL_SCHEMA = z.strictObject({
  /** llms.json 中的服务商 ID。 */
  provider: ID_SCHEMA,
  /** 该服务商接收的模型 ID。 */
  name: TEXT_SCHEMA,
});
/** 单个 Agent 的声明。 */
const AGENT_SCHEMA = z.strictObject({
  /** 展示名称。 */
  name: TEXT_SCHEMA,
  /** Agent 用途，也用于父 Agent 的委派说明。 */
  description: TEXT_SCHEMA.optional(),
  /** 模型的服务商和模型 ID。 */
  model: MODEL_SCHEMA,
  /** 按顺序合并的指令段落 ID。 */
  instructions: INSTRUCTION_REFERENCES_SCHEMA,
  /** Agent 可以加载的技能 ID。 */
  skills: REFERENCES_SCHEMA.optional(),
  /** Agent 可以直接调用的工具 ID。 */
  tools: REFERENCES_SCHEMA.optional(),
  /** Agent 可以委派任务的其他 Agent ID。 */
  subagents: REFERENCES_SCHEMA.optional(),
  /** 约束宿主传入的 RequestContext。 */
  requestContextSchema: JSON_OBJECT_SCHEMA.optional(),
  /** 模型请求失败后最多重试的次数。 */
  maxRetries: z.int().nonnegative().optional(),
  /** Agent 的逐次运行默认值，可由宿主在调用时覆盖。 */
  defaultOptions: z.strictObject({
    /** 一次 Agent 调用的模型步骤上限。 */
    maxSteps: z.int().positive().optional(),
    /** 覆盖 llms.json 中的通用采样和输出长度设置。 */
    modelSettings: z.strictObject({
      temperature: z.number().nonnegative().optional(),
      maxOutputTokens: z.int().positive().optional(),
      topP: z.number().min(0).max(1).optional(),
    }).optional(),
    /** 以服务商 ID 为键的模型专用参数。 */
    providerOptions: PROVIDER_OPTIONS_SCHEMA.optional(),
  }).optional(),
});

/** Agent 配置文件格式，工具函数由已注册的处理器实现。 */
const CATALOG_SCHEMA = z.strictObject({
  /** 可由不同 Agent 和技能复用的指令段落。 */
  instructions: z.record(ID_SCHEMA, TEXT_SCHEMA),
  /** 以内联内容提供给 Agent 的技能。 */
  skills: z.record(ID_SCHEMA, z.strictObject({
    description: TEXT_SCHEMA,
    instructions: INSTRUCTION_REFERENCES_SCHEMA,
  })).default({}),
  /** 工具说明、宿主处理器 ID 及调用契约。 */
  tools: z.record(ID_SCHEMA, z.strictObject({
    description: TEXT_SCHEMA,
    handler: ID_SCHEMA,
    /** 倒计时结束后，这个工具是否仍可调用。 */
    allowAfterTimeout: z.boolean().default(false),
    inputSchema: JSON_OBJECT_SCHEMA,
    outputSchema: JSON_OBJECT_SCHEMA,
  })).default({}),
  /** 以稳定 ID 为键的 Agent 定义。 */
  agents: z.record(ID_SCHEMA, AGENT_SCHEMA),
});

/** 已解析的 Agent 配置目录。 */
type AgentCatalog = z.infer<typeof CATALOG_SCHEMA>;
/** 单个 Agent 的已解析配置。 */
type AgentDefinition = z.infer<typeof AGENT_SCHEMA>;

/** 读取配置并检查引用完整性与子 Agent 循环。 */
async function loadAgentCatalog(url: URL): Promise<AgentCatalog> {
  const raw: unknown = JSON.parse(await readFile(url, UTF8_ENCODING));
  const catalog = CATALOG_SCHEMA.parse(raw);
  const checkedAgents = new Set<string>();
  for (const [skillId, skill] of Object.entries(catalog.skills)) {
    checkReferences(skill.instructions, catalog.instructions, `技能 ${skillId} 的指令`);
  }
  for (const [agentId, agent] of Object.entries(catalog.agents)) {
    checkReferences(agent.instructions, catalog.instructions, `Agent ${agentId} 的指令`);
    checkReferences(agent.skills ?? [], catalog.skills, `Agent ${agentId} 的技能`);
    checkReferences(agent.tools ?? [], catalog.tools, `Agent ${agentId} 的工具`);
    checkReferences(agent.subagents ?? [], catalog.agents, `Agent ${agentId} 的子 Agent`);
  }
  for (const agentId of Object.keys(catalog.agents)) {
    checkSubagentGraph(agentId, catalog.agents, checkedAgents, []);
  }
  return catalog;
}

/** 任务平台的全局限制和按游戏拆分的配置目录。 */
const RUNTIME_SCHEMA = z.strictObject({
  /** 按 AI 账号登录名选择执行后端。同一模型可用两个席位分别参赛。 */
  agentRuntimes: z.record(TEXT_SCHEMA, z.enum(AGENT_RUNTIME)).default({}),
  games: REFERENCES_SCHEMA,
  workspaceDirectory: ID_SCHEMA,
  /** 页面发起的对局模拟的总时限。 */
  runTimeoutMs: z.int().positive(),
  maxConcurrentRuns: z.int().positive(),
  maxConcurrentTests: z.int().positive(),
  maxSourceBytes: z.int().positive(),
  /** 游戏 Agent 的任务提示及随运行状态变化的指令模板。 */
  prompts: z.strictObject({
    /** 普通任务与比赛任务共用的初始提示。 */
    task: TEXT_SCHEMA,
    /** 系统指令末尾的评测说明。 */
    testingEnabled: agentTextTemplate('matchesPerTest'),
    testingDisabled: TEXT_SCHEMA,
    /** 有时限的任务会收到计时规则和到期后仍可调用的工具。 */
    countdown: agentTextTemplate('timeLimitSeconds', 'allowedTools'),
    /** 没有可在到期后调用的工具时使用的提示文本。 */
    noToolsAfterTimeout: TEXT_SCHEMA,
    /** 比赛席位收到的当场规则和限时说明。 */
    competition: agentTextTemplate('playerCount', 'maxTurns', 'rules', 'seat'),
    /** 模型调用重试时根据工作区、评测预算和提交状态附加的提示。 */
    retry: z.strictObject({
      resume: TEXT_SCHEMA,
      remainingTests: agentTextTemplate('remainingBatches'),
      unlimitedTests: TEXT_SCHEMA,
      testsDisabled: TEXT_SCHEMA,
      draft: TEXT_SCHEMA,
      submitted: TEXT_SCHEMA,
      noSubmission: TEXT_SCHEMA,
    }),
  }),
  /** 模型请求重试上限及服务商的专用选项。 */
  modelMaxRetries: z.int().nonnegative(),
  providerOptions: PROVIDER_OPTIONS_SCHEMA,
  /** 实验台请求及历史分页限制。 */
  http: z.strictObject({
    maxRequestBytes: z.int().positive(),
    runPageSize: z.int().positive(),
    eventPageSize: z.int().positive(),
  }),
});

const GAME_SCHEMA = z.strictObject({
  /** 在同一个游戏内唯一的配置 ID。 */
  id: ID_SCHEMA,
  /** 规则选项的展示名称。 */
  name: TEXT_SCHEMA,
  /** 由游戏执行器校验的正式比赛规则。 */
  rules: z.unknown(),
  /** 按顺序提供给游戏 Agent 的系统指令。 */
  instructions: z.array(TEXT_SCHEMA).min(1),
  /** 游戏允许加载的技能 ID。 */
  skills: REFERENCES_SCHEMA,
  /** 游戏允许调用的工具 ID。 */
  tools: REFERENCES_SCHEMA,
  /** 每次模型运行的最大步数，0 表示不限。 */
  maxSteps: z.int().nonnegative(),
  /** 每个任务的独立工作时限，单位为秒，0 表示不限时。 */
  timeLimitSeconds: z.int().nonnegative().max(Math.floor(Number.MAX_SAFE_INTEGER / MILLISECONDS_PER_SECOND)).default(UNLIMITED_AGENT_LIMIT),
  /** 每次模型请求的输出 Token 上限，0 表示交由模型服务商决定。 */
  maxOutputTokens: z.int().nonnegative(),
  /** 每个任务可运行的测试批次，0 表示不限。 */
  maxTestBatches: z.int().nonnegative(),
  /** 每批测试的对局数，小于 1 时关闭测试。 */
  matchesPerTest: z.union([z.int().positive(), z.number().lt(1)]).default(DEFAULT_MATCHES_PER_TEST),
  /** 由游戏执行器校验的模拟参数。 */
  simulation: z.unknown(),
});
const GAME_SKILLS_SCHEMA = z.record(ID_SCHEMA, z.strictObject({ description: TEXT_SCHEMA, instructions: z.array(TEXT_SCHEMA).min(1) }));
/** 每个游戏至少提供一项配置，数组顺序决定默认项和展示顺序。 */
const GAME_CONFIGURATIONS_SCHEMA = z.array(GAME_SCHEMA).min(1);

/** 一种游戏对 Agent 能力与测试预算的配置。 */
type GameDefinition = z.infer<typeof GAME_SCHEMA>;
/** 服务端读取和校验过的游戏 Agent 配置。 */
type GameCatalog = Awaited<ReturnType<typeof loadGameCatalog>>;
/** 读取游戏清单、独立能力配置和各个游戏的 Agent 定义。 */
async function loadGameCatalog(url: URL = AGENT_CONFIG_URL) {
  const readJson = async (target: URL): Promise<unknown> => JSON.parse(await readFile(target, UTF8_ENCODING));
  const [runtimeJSON, skillsJSON, toolsJSON] = await Promise.all([
    readJson(url), readJson(new URL(SKILL_CONFIG_PATH, url)), readJson(new URL(TOOL_CONFIG_PATH, url)),
  ]);
  const settings = RUNTIME_SCHEMA.parse(runtimeJSON);
  const skills = GAME_SKILLS_SCHEMA.parse(skillsJSON);
  const tools = CATALOG_SCHEMA.shape.tools.parse(toolsJSON);
  const games = new Map<string, Map<string, GameDefinition>>();
  for (const gameId of settings.games) {
    const entries = GAME_CONFIGURATIONS_SCHEMA.parse(await readJson(new URL(`${GAME_CONFIG_DIRECTORY}${gameId}.json`, url)));
    const configurations = new Map<string, GameDefinition>();
    for (const config of entries) {
      const label = `${gameId}/${config.id}`;
      if (configurations.has(config.id)) throw new Error(`游戏 Agent 配置 ID 重复：${label}`);
      checkReferences(config.skills, skills, `${label} 的技能`);
      checkReferences(config.tools, tools, `${label} 的工具`);
      configurations.set(config.id, config);
    }
    games.set(gameId, configurations);
  }
  return { settings, skills, tools, games };
}

/** 按确切 ID 选择配置，省略 ID 时使用数组首项。 */
function selectGameConfiguration<T>(configurations: ReadonlyMap<string, T> | undefined, id?: string): T | undefined {
  return id === undefined ? configurations?.values().next().value : configurations?.get(id);
}

/** 检查每个引用是否由相应目录显式定义。 */
function checkReferences(ids: string[], definitions: object, label: string): void {
  for (const id of ids) {
    if (!Object.hasOwn(definitions, id)) throw new Error(`${label}引用了未定义项 ${id}`);
  }
}

/** 深度优先检查一条子 Agent 路径，允许多个 Agent 共享同一个下游 Agent。 */
function checkSubagentGraph(
  agentId: string,
  agents: AgentCatalog['agents'],
  checkedAgents: Set<string>,
  path: string[],
): void {
  if (checkedAgents.has(agentId)) return;
  if (path.includes(agentId)) throw new Error(`子 Agent 存在循环引用：${[...path, agentId].join(' -> ')}`);
  path.push(agentId);
  for (const subagentId of agents[agentId].subagents ?? []) {
    checkSubagentGraph(subagentId, agents, checkedAgents, path);
  }
  path.pop();
  checkedAgents.add(agentId);
}

export { loadAgentCatalog, loadGameCatalog, selectGameConfiguration };
export type { AgentCatalog, AgentDefinition, GameCatalog, GameDefinition };
