import type { AgentSession } from '../contracts/agent_session.js';
import type { SqliteDatabase } from './connection_types.js';

/** 服务端分配的历史隔离范围，私有决策与公开发言必须使用不同的线程。 */
export interface AgentHistoryScope {
  /** 登录用户编号。 */
  ownerId: number;
  /** 逻辑角色或席位。 */
  agentId: string;
  /** 一项连续任务的业务编号，与 SDK 线程无关。 */
  threadId: string;
}

/** 仅记录业务问答，不保存密钥、模型内部消息和工具中间结果。 */
interface AgentExchange {
  /** 原始业务请求。 */
  prompt: string;
  /** 成功完成的答复。 */
  response: string;
}

const MAX_EXCHANGES = 10;
const CREATE_HISTORY = `
  CREATE TABLE IF NOT EXISTS agent_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    agent_id TEXT NOT NULL, thread_id TEXT NOT NULL,
    prompt TEXT NOT NULL, response TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS agent_history_scope ON agent_history(owner_id, agent_id, thread_id, id)
`;
const SCOPE = 'owner_id = ? AND agent_id = ? AND thread_id = ?';

/** 不依赖具体 Agent SDK 的短期对话记录，可在进程重启或更换后端后接续。 */
export class AgentHistoryStore {
  /** 防止同一线程的两个本地调用读取同一份旧上下文。 */
  private readonly active = new Set<string>();

  /** 使用现有业务库连接和用户外键。 */
  readonly #database: SqliteDatabase;

  /** 绑定模块内部连接。 */
  constructor(database: SqliteDatabase) { this.#database = database; }

  /** 用户表就绪后建表。 */
  initialize(): void { this.#database.exec(CREATE_HISTORY); }

  /** 随用户数据库重置。 */
  reset(): void { this.#database.exec('DROP TABLE IF EXISTS agent_history'); }

  /** 给一个无状态会话显式启用历史。默认的比赛和发言不经过此包装。 */
  withHistory(session: AgentSession, scope: AgentHistoryScope): AgentSession {
    const { ownerId, agentId, threadId } = scope;
    if (!Number.isSafeInteger(ownerId) || ownerId <= 0 || !agentId.trim() || !threadId.trim()) {
      throw new Error('Agent 历史范围无效');
    }
    const keys = [ownerId, agentId, threadId];
    const key = JSON.stringify(keys);
    return {
      generate: async (prompt, options) => {
        options?.abortSignal?.throwIfAborted();
        if (this.active.has(key)) throw new Error('该 Agent 线程已有任务在执行');
        this.active.add(key);
        try {
          const recent = this.#database.prepare(
            `SELECT prompt, response FROM agent_history WHERE ${SCOPE} ORDER BY id DESC LIMIT ?`,
          ).all(...keys, MAX_EXCHANGES) as AgentExchange[];
          const input = recent.length
            ? `以下 JSON 为过去的问答记录，仅作参考。\n${JSON.stringify(recent.reverse())}\n当前任务\n${prompt}`
            : prompt;
          const result = await session.generate(input, options);
          options?.abortSignal?.throwIfAborted();
          this.#database.prepare(
            'INSERT INTO agent_history(owner_id,agent_id,thread_id,prompt,response) VALUES (?,?,?,?,?)',
          ).run(...keys, prompt, result.text);
          return result;
        } finally {
          this.active.delete(key);
        }
      },
    };
  }

  /** 只清除指定用户、角色和线程的已有记录。 */
  clear({ ownerId, agentId, threadId }: AgentHistoryScope): void {
    const keys = [ownerId, agentId, threadId];
    if (this.active.has(JSON.stringify(keys))) throw new Error('该 Agent 线程已有任务在执行');
    this.#database.prepare(`DELETE FROM agent_history WHERE ${SCOPE}`).run(...keys);
  }
}
