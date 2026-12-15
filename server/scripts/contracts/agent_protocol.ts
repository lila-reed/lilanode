/** 编程比赛每个席位可单独选择的后端。 */
export const AGENT_RUNTIME = Object.freeze({ mastra: "mastra", codex: "codex" });

/** 任务状态在 API 和 SQLite 中使用同一取值。 */
export const AGENT_RUN_STATUS = Object.freeze({
  queued: "queued",
  running: "running",
  completed: "completed",
  failed: "failed",
  interrupted: "interrupted",
});

/** 实验台持久化的事件类型和页面读取的 Mastra 流事件类型。 */
export const AGENT_EVENT = Object.freeze({
  queued: "queued",
  running: "running",
  status: "status",
  candidate: "candidate",
  benchmarkStart: "benchmark-start",
  benchmark: "benchmark",
  submission: "submission",
  finalized: "finalized",
  modelRetry: "model-retry",
  final: "final",
  simulationStart: "simulation-start",
  simulation: "simulation",
  simulationError: "simulation-error",
  toolError: "tool-error",
  toolCall: "tool-call",
  toolResult: "tool-result",
  stepStart: "step-start",
  stepFinish: "step-finish",
  textDelta: "text-delta",
  reasoningDelta: "reasoning-delta",
  error: "error",
});
