import type { SqliteDatabase, SqliteWriteResult } from './connection_types.js';
import { AGENT_EVENT, AGENT_RUN_STATUS } from '../contracts/agent_protocol.js';
import { getLogManager } from '../utility/log_manager.js';

/** 由发起人持有的 Agent 任务状态。 */
export interface AgentRunRow {
  /** 任务标识。 */
  id: string;
  /** 发起人编号。 */
  owner_id: number;
  /** AI 用户编号。 */
  ai_user_id: number;
  /** 任务创建时所选 AI 用户的登录名。 */
  ai_username: string | null;
  /** 任务开始时的 AI 昵称。 */
  ai_name: string;
  /** 游戏标识。 */
  game: string;
  /** 当前模型标识。 */
  model: string;
  /** 持久化状态。 */
  status: AgentRunStatus;
  /** 提交结果摘要。 */
  result: string | null;
  /** 提交源码哈希。 */
  source_hash: string | null;
  /** 任务结束时剩余的工作毫秒数，旧任务和不限时任务为空。 */
  remaining_ms: number | null;
  /** 失败原因。 */
  error: string | null;
  /** 创建时间。 */
  created_at: string;
  /** 最近更新时间。 */
  updated_at: string;
}

/** 数据库与运行时使用同一组任务状态。 */
export type AgentRunStatus = (typeof AGENT_RUN_STATUS)[keyof typeof AGENT_RUN_STATUS];
/** 可以写入任务结束记录的状态。 */
export type AgentRunTerminalStatus = Exclude<AgentRunStatus, typeof AGENT_RUN_STATUS.queued | typeof AGENT_RUN_STATUS.running>;

/** 一个可增量读取的任务事件。 */
export interface AgentEventRow {
  /** 事件游标。 */
  id: number;
  /** 事件类型。 */
  type: string;
  /** 事件 JSON。 */
  data: string;
  /** 创建时间。 */
  created_at: string;
}

/** 一场归档比赛在历史列表中使用的任务统计。 */
export interface AgentMatchRow {
  /** 比赛归档编号。 */
  /** 任务标识。 */
  id: string;
  /** 登记比赛的时间。 */
  createdAt: string;
  /** 席位总数。 */
  playerCount: number;
  /** 正在运行或等待运行的席位数。 */
  activeCount: number;
  /** 形成有效提交的席位数。 */
  completedCount: number;
  /** 未完成或中断的席位数。 */
  failedCount: number;
}

const AGENT_INPUT_COLUMN = 'input_json';
const AGENT_MATCH_COLUMN = 'match_id';
const AGENT_REMAINING_TIME_COLUMN = 'remaining_ms';
const CREATE_AGENT_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS agent_runs (
    id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ai_user_id INTEGER NOT NULL, ai_username TEXT, ai_name TEXT NOT NULL, game TEXT NOT NULL, model TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '${AGENT_RUN_STATUS.queued}', result TEXT, source_hash TEXT, error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ${AGENT_INPUT_COLUMN} TEXT, ${AGENT_MATCH_COLUMN} TEXT, ${AGENT_REMAINING_TIME_COLUMN} INTEGER
  );
  CREATE INDEX IF NOT EXISTS agent_runs_owner ON agent_runs(owner_id, created_at, id);
  CREATE TABLE IF NOT EXISTS agent_run_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    type TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS agent_events_run ON agent_run_events(run_id, id);
`;
const CHECK_AGENT_RUN_COLUMNS_SQL = 'PRAGMA table_info(agent_runs)';
const AI_USERNAME_COLUMN = 'ai_username';
const ADD_AGENT_RUN_USERNAME_SQL = `ALTER TABLE agent_runs ADD COLUMN ${AI_USERNAME_COLUMN} TEXT`;
const ADD_AGENT_RUN_INPUT_SQL = `ALTER TABLE agent_runs ADD COLUMN ${AGENT_INPUT_COLUMN} TEXT`;
const ADD_AGENT_RUN_MATCH_SQL = `ALTER TABLE agent_runs ADD COLUMN ${AGENT_MATCH_COLUMN} TEXT`;
const ADD_AGENT_REMAINING_TIME_SQL = `ALTER TABLE agent_runs ADD COLUMN ${AGENT_REMAINING_TIME_COLUMN} INTEGER`;
const INSERT_AGENT_RUN_SQL = `INSERT INTO agent_runs (id, owner_id, ai_user_id, ai_name, game, model, ai_username, ${AGENT_INPUT_COLUMN}, ${AGENT_MATCH_COLUMN}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const AGENT_RUN_COLUMNS_SQL = `id, owner_id, ai_user_id, ai_username, ai_name, game, model, status, result, source_hash, error, created_at, updated_at, ${AGENT_REMAINING_TIME_COLUMN}`;
const FIND_AGENT_RUN_SQL = `SELECT ${AGENT_RUN_COLUMNS_SQL} FROM agent_runs WHERE id = ? AND owner_id = ? AND ${AGENT_MATCH_COLUMN} IS ?`;
const FIND_AGENT_RUN_INPUT_SQL = `SELECT ${AGENT_INPUT_COLUMN} FROM agent_runs WHERE id = ? AND owner_id = ?`;
const ACTIVE_AGENT_STATES_SQL = `'${AGENT_RUN_STATUS.queued}', '${AGENT_RUN_STATUS.running}'`;
const LIST_AGENT_RUNS_SQL = `SELECT ${AGENT_RUN_COLUMNS_SQL} FROM agent_runs WHERE owner_id = ? AND ${AGENT_MATCH_COLUMN} IS NULL ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`;
const LIST_AGENT_MATCHES_SQL = `
  SELECT ${AGENT_MATCH_COLUMN} AS id, MIN(created_at) AS createdAt, COUNT(*) AS playerCount,
    COUNT(*) FILTER (WHERE status IN (${ACTIVE_AGENT_STATES_SQL})) AS activeCount,
    COUNT(*) FILTER (WHERE status = '${AGENT_RUN_STATUS.completed}') AS completedCount,
    COUNT(*) FILTER (WHERE status IN ('${AGENT_RUN_STATUS.failed}', '${AGENT_RUN_STATUS.interrupted}')) AS failedCount
  FROM agent_runs WHERE owner_id = ? AND ${AGENT_MATCH_COLUMN} IS NOT NULL
  GROUP BY ${AGENT_MATCH_COLUMN} ORDER BY MAX(rowid) DESC LIMIT ? OFFSET ?
`;
const START_AGENT_RUN_SQL = `UPDATE agent_runs SET status = '${AGENT_RUN_STATUS.running}', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = '${AGENT_RUN_STATUS.queued}'`;
const FINISH_AGENT_RUN_SQL = `UPDATE agent_runs SET status = ?, result = ?, source_hash = ?, error = ?, ${AGENT_REMAINING_TIME_COLUMN} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN (${ACTIVE_AGENT_STATES_SQL})`;
const SAVE_AGENT_SUBMISSION_SQL = `UPDATE agent_runs SET source_hash = ?, result = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = '${AGENT_RUN_STATUS.running}'`;
const INSERT_AGENT_EVENT_SQL = 'INSERT INTO agent_run_events (run_id, type, data) SELECT id, ?, ? FROM agent_runs WHERE id = ?';
const LIST_AGENT_EVENTS_SQL = 'SELECT id, type, data, created_at FROM agent_run_events WHERE run_id = ? AND id > ? ORDER BY id LIMIT ?';
const DROP_AGENT_TABLES_SQL = 'DROP TABLE IF EXISTS agent_run_events; DROP TABLE IF EXISTS agent_runs;';
const AGENT_INTERRUPTED_MESSAGE = '服务器重启，任务已中断';
const AGENT_RECOVERED_MESSAGE = '服务器重启，已恢复提交';
const AGENT_INTERRUPTED_EVENT = JSON.stringify({ status: AGENT_RUN_STATUS.interrupted, message: AGENT_INTERRUPTED_MESSAGE });
const AGENT_RECOVERED_EVENT = JSON.stringify({ status: AGENT_RUN_STATUS.completed, message: AGENT_RECOVERED_MESSAGE });
const INTERRUPT_AGENT_RUNS_SQL = `
  BEGIN;
  INSERT INTO agent_run_events (run_id, type, data)
    SELECT id, '${AGENT_EVENT.status}', CASE WHEN source_hash IS NULL THEN '${AGENT_INTERRUPTED_EVENT}'
      ELSE '${AGENT_RECOVERED_EVENT}' END
    FROM agent_runs WHERE status IN (${ACTIVE_AGENT_STATES_SQL});
  UPDATE agent_runs SET status = CASE WHEN source_hash IS NULL THEN '${AGENT_RUN_STATUS.interrupted}' ELSE '${AGENT_RUN_STATUS.completed}' END,
    error = CASE WHEN source_hash IS NULL THEN '${AGENT_INTERRUPTED_MESSAGE}' ELSE NULL END, updated_at = CURRENT_TIMESTAMP
    WHERE status IN (${ACTIVE_AGENT_STATES_SQL});
  COMMIT;
`;
const COUNT_LAST_CHANGES_SQL = 'SELECT changes() AS changes';
const LOG_SOURCE_FILE = 'agent_run_store.ts';

/** 负责实验台 Agent 任务与事件的 SQLite 持久化。 */
export class AgentRunStore {
  /** 复用 SQLite 管理器打开的连接。 */
  constructor(private readonly database: SqliteDatabase) {}

  /** 创建实验台任务表并迁移旧字段。 */
  public initialize(): void {
    this.database.exec(CREATE_AGENT_TABLES_SQL);
    const agentColumns = this.database.prepare(CHECK_AGENT_RUN_COLUMNS_SQL).all() as Array<{ name: string }>;
    if (!agentColumns.some((column) => column.name === AI_USERNAME_COLUMN)) this.database.exec(ADD_AGENT_RUN_USERNAME_SQL);
    if (!agentColumns.some((column) => column.name === AGENT_INPUT_COLUMN)) this.database.exec(ADD_AGENT_RUN_INPUT_SQL);
    if (!agentColumns.some((column) => column.name === AGENT_MATCH_COLUMN)) this.database.exec(ADD_AGENT_RUN_MATCH_SQL);
    if (!agentColumns.some((column) => column.name === AGENT_REMAINING_TIME_COLUMN)) this.database.exec(ADD_AGENT_REMAINING_TIME_SQL);
  }

  /** 删除实验台任务表，供数据库重置使用。 */
  public reset(): void { this.database.exec(DROP_AGENT_TABLES_SQL); }

  /** 将上次进程遗留的任务恢复为终态。 */
  public interruptAgentRuns(): void {
    this.database.exec(INTERRUPT_AGENT_RUNS_SQL);
    const { changes } = this.database.prepare(COUNT_LAST_CHANGES_SQL).get() as SqliteWriteResult;
    getLogManager().info(LOG_SOURCE_FILE, '遗留 Agent 任务已检查', { finalizedRunCount: changes });
  }

  /** 为已校验的游戏和 AI 用户一并保存任务和参数快照。 */
  public createAgentRun(id: string, owner: number, aiUserId: number, aiName: string, game: string, model: string,
    aiUsername: string | null = null, inputJson: string | null = null, matchId: string | null = null): void {
    this.database.prepare(INSERT_AGENT_RUN_SQL).run(id, owner, aiUserId, aiName, game, model, aiUsername, inputJson, matchId);
  }

  /** 在同一事务中登记一组 Agent，避免只创建一部分席位。 */
  public createAgentRuns(rows: Parameters<AgentRunStore['createAgentRun']>[], queuedEvents: object[]): void {
    this.database.exec('BEGIN');
    try {
      for (const [index, row] of rows.entries()) {
        this.createAgentRun(...row);
        this.appendAgentEvent(row[0], AGENT_EVENT.queued, queuedEvents[index]);
      }
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      getLogManager().error(LOG_SOURCE_FILE, '批量登记 Agent 任务失败，事务已回滚', { runCount: rows.length, error });
      throw error;
    }
    getLogManager().info(LOG_SOURCE_FILE, 'Agent 任务已批量登记', { runCount: rows.length });
  }

  /** 切换候选后让任务详情反映实际连接，快照只含业务信息。 */
  public updateAgentModel(id: string, model: string, input: string): void {
    this.database.prepare('UPDATE agent_runs SET model = ?, input_json = ? WHERE id = ?').run(model, input, id);
  }

  /** 强制限定在发起者的记录中查询。 */
  public findAgentRun(id: string, owner: number, matchId: string | null = null): AgentRunRow | undefined {
    return this.database.prepare(FIND_AGENT_RUN_SQL).get(id, owner, matchId) as AgentRunRow | undefined;
  }

  /** 按需读取发起者任务的原始参数快照。 */
  public findAgentRunInput(id: string, owner: number): string | null | undefined {
    const row = this.database.prepare(FIND_AGENT_RUN_INPUT_SQL).get(id, owner) as { [AGENT_INPUT_COLUMN]: string | null } | undefined;
    return row?.[AGENT_INPUT_COLUMN];
  }

  /** 分页返回用户的任务。 */
  public listAgentRuns(owner: number, offset: number, limit: number): AgentRunRow[] {
    return this.database.prepare(LIST_AGENT_RUNS_SQL).all(owner, limit, offset) as AgentRunRow[];
  }

  /** 分页读取发起者的比赛，包括升级前已归档的记录。 */
  public listAgentMatches(owner: number, offset: number, limit: number): AgentMatchRow[] {
    return this.database.prepare(LIST_AGENT_MATCHES_SQL).all(owner, limit, offset) as AgentMatchRow[];
  }

  /** 标记任务为运行中。 */
  public startAgentRun(id: string): void {
    const { changes } = this.database.prepare(START_AGENT_RUN_SQL).run(id);
    if (changes > 0) getLogManager().info(LOG_SOURCE_FILE, 'Agent 任务已进入运行状态', { runId: id });
    else getLogManager().warn(LOG_SOURCE_FILE, 'Agent 任务状态更新未匹配排队记录', { runId: id });
  }

  /** 在最终回复前记录已落盘的提交，服务器重启后仍可恢复。 */
  public saveAgentSubmission(id: string, hash: string, summary: string): void {
    this.database.prepare(SAVE_AGENT_SUBMISSION_SQL).run(hash, summary, id);
  }

  /** 记录任务终态、已提交源码的哈希及冻结的倒计时读数。 */
  public finishAgentRun(id: string, status: AgentRunTerminalStatus, result: string | null, hash: string | null,
    error: string | null, remainingMs: number | null = null): void {
    const { changes } = this.database.prepare(FINISH_AGENT_RUN_SQL).run(status, result, hash, error, remainingMs, id);
    if (changes === 0) getLogManager().warn(LOG_SOURCE_FILE, 'Agent 任务终态更新未匹配活动记录', { runId: id, status });
  }

  /** 附加任务记录，用户被删除后不再写入已清理的任务。 */
  public appendAgentEvent(runId: string, type: string, data: object): void {
    this.database.prepare(INSERT_AGENT_EVENT_SQL).run(type, JSON.stringify(data), runId);
  }

  /** 按事件游标增量读取任务记录。调用方应先检查任务归属。 */
  public listAgentEvents(runId: string, after: number, limit: number): AgentEventRow[] {
    return this.database.prepare(LIST_AGENT_EVENTS_SQL).all(runId, after, limit) as AgentEventRow[];
  }
}
