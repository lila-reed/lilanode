import type { SqliteDatabase } from './connection_types.js';
import { createRequire } from 'node:module';
import { EUserRole, UserRow, LoginSessionRow } from './user.data.js'
import { AgentRunStore, type AgentRunRow } from './agent_run_store.js';
import { getLogManager } from '../utility/log_manager.js';
import { notifySessionRevoked, notifyUserDeleted } from '../utility/account_lifecycle.js';
import { LLMChatStore } from './llm_chat_store.js';
import { AgentHistoryStore } from './agent_history_store.js';
import { ModelStore } from './model_store.js';

/** SQLite 数据库驱动的构造器签名。 */
interface SqliteDatabaseConstructor {
  new (filePath: string): SqliteDatabase;
}

/** 用户会话及其最后访问时间。 */
interface UserSessionActivity {
  id: string;
  last_access_at: string | null;
  created_at: string;
}

/** 创建用户时可从 AI 配置继承的资料。 */
interface NewUserProfile {
  /** 用户列表显示的昵称。 */
  nickname: string;
  /** 用户资料使用的性别值。 */
  gender?: string;
  /** 头像的公开 URL 路径。 */
  avatarPath: string;
  /** AI 账户的角色资料关联。 */
  aiBaseId?: string;
}

/** 可插拔 SQLite 模块的生命周期接口。 */
export interface SqliteExtension {
  initialize?(): void;
  reset?(): void;
  deleteUserData?(userId: number): void;
}
/** 扩展通过连接工厂挂接，公共 SQLite 不导入具体业务模块。 */
export type SqliteExtensionFactory = (database: SqliteDatabase) => SqliteExtension;
const sqliteExtensionFactories = new Map<string, SqliteExtensionFactory>();

/** 由发起人持有的 Agent 任务状态。 */
const REQUIRE = createRequire(import.meta.url);
const SQLITE_DATABASE_CONSTRUCTOR = REQUIRE('better-sqlite3') as SqliteDatabaseConstructor;
const LOG_SOURCE_FILE = 'sqlite_manager.ts';
const DEFAULT_USER_GENDER = '女';
const ENABLE_FOREIGN_KEYS_SQL = 'PRAGMA foreign_keys = ON';
const CREATE_USERS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT '${EUserRole.OrdinaryUser}',
    nickname TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT '女',
    bio TEXT NOT NULL DEFAULT '',
    avatar_path TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`;
const CHECK_USER_COLUMNS_SQL = 'PRAGMA table_info(users)';
const ADD_USER_ROLE_COLUMN_SQL = `ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT '${EUserRole.OrdinaryUser}'`;
const ADD_USER_PASSWORD_HASH_COLUMN_SQL = 'ALTER TABLE users ADD COLUMN password_hash TEXT';
const ADD_USER_NICKNAME_COLUMN_SQL = "ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT ''";
const ADD_USER_GENDER_COLUMN_SQL = "ALTER TABLE users ADD COLUMN gender TEXT NOT NULL DEFAULT '女'";
const ADD_USER_BIO_COLUMN_SQL = "ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''";
const ADD_USER_AVATAR_COLUMN_SQL = 'ALTER TABLE users ADD COLUMN avatar_path TEXT';
const ADD_AI_BASE_COLUMN_SQL = 'ALTER TABLE users ADD COLUMN ai_base_id TEXT';
const BACKFILL_USER_NICKNAME_SQL = "UPDATE users SET nickname = username WHERE nickname = ''";
const CREATE_LOGIN_SESSIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS login_sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_access_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`;
const ADD_SESSION_LAST_ACCESS_COLUMN_SQL = 'ALTER TABLE login_sessions ADD COLUMN last_access_at TEXT';
const BACKFILL_SESSION_LAST_ACCESS_SQL = 'UPDATE login_sessions SET last_access_at = CURRENT_TIMESTAMP WHERE last_access_at IS NULL';
const CHECK_SESSION_COLUMN_SQL = 'PRAGMA table_info(login_sessions)';
const USER_FIELDS = 'id, username, role, nickname, gender, bio, avatar_path, ai_base_id';
const FIND_USER_SQL = `SELECT ${USER_FIELDS} FROM users WHERE username = ?`;
const FIND_USER_BY_ID_SQL = `SELECT ${USER_FIELDS} FROM users WHERE id = ?`;
const LIST_USERS_SQL = `SELECT ${USER_FIELDS} FROM users ORDER BY id`;
const CREATE_USER_SQL = `
  INSERT INTO users (username, role, nickname, gender, bio, avatar_path, ai_base_id) VALUES (?, ?, ?, ?, '', ?, ?)
  RETURNING ${USER_FIELDS}
`;
const FIND_USER_PASSWORD_HASH_SQL = 'SELECT password_hash FROM users WHERE id = ?';
const CREATE_USER_WITH_PASSWORD_SQL = `
  INSERT INTO users (username, password_hash, role, nickname, gender, bio, avatar_path, ai_base_id)
  VALUES (?, ?, ?, ?, ?, '', NULL, NULL)
  ON CONFLICT(username) DO NOTHING
  RETURNING ${USER_FIELDS}
`;
const INITIALIZE_USER_PASSWORD_SQL = "UPDATE users SET password_hash = ? WHERE id = ? AND (password_hash IS NULL OR password_hash = '')";
const UPDATE_USER_PASSWORD_SQL = 'UPDATE users SET password_hash = ? WHERE id = ?';
const UPDATE_USER_ROLE_SQL = 'UPDATE users SET role = ? WHERE id = ?';
const DELETE_OTHER_USER_SESSIONS_SQL = 'DELETE FROM login_sessions WHERE user_id = ? AND id <> ?';
const UPDATE_PROFILE_SQL = 'UPDATE users SET nickname = ?, gender = ?, bio = ? WHERE id = ?';
const UPDATE_AVATAR_SQL = 'UPDATE users SET avatar_path = ? WHERE id = ?';
const DELETE_USER_SESSIONS_SQL = 'DELETE FROM login_sessions WHERE user_id = ?';
const DELETE_USER_SQL = 'DELETE FROM users WHERE id = ?';
const DELETE_ALL_SESSIONS_SQL = 'DELETE FROM login_sessions';
const DROP_SESSIONS_TABLE_SQL = 'DROP TABLE IF EXISTS login_sessions';
const DROP_USERS_TABLE_SQL = 'DROP TABLE IF EXISTS users';
const CREATE_SESSION_SQL = 'INSERT INTO login_sessions (id, user_id, last_access_at) VALUES (?, ?, CURRENT_TIMESTAMP)';
const FIND_SESSION_SQL = `
  SELECT login_sessions.id, login_sessions.user_id, users.username, users.role,
    users.nickname, users.gender, users.bio, users.avatar_path,
    login_sessions.created_at, login_sessions.last_access_at
  FROM login_sessions
  INNER JOIN users ON users.id = login_sessions.user_id
  WHERE login_sessions.id = ?
`;
const FIND_USER_SESSIONS_SQL = 'SELECT id, last_access_at, created_at FROM login_sessions WHERE user_id = ?';
const DELETE_SESSION_SQL = 'DELETE FROM login_sessions WHERE id = ?';
const DELETE_OLDER_ROOM_SESSION_SQL = `
  DELETE FROM login_sessions
  WHERE rowid = (
    SELECT rowid FROM login_sessions WHERE user_id = ? AND id IN (?, ?)
    ORDER BY rowid DESC LIMIT 1 OFFSET 1
  )
  RETURNING id
`;
const UPDATE_SESSION_ACCESS_SQL = 'UPDATE login_sessions SET last_access_at = CURRENT_TIMESTAMP WHERE id = ?';
/** 提供登录功能所需的 SQLite 用户和临时登录 ID 访问接口。 */
class SqliteManager {
  readonly #database: SqliteDatabase;
  /** 使用当前连接保存用户的 LLM 对话。 */
  public readonly llmChat: LLMChatStore;
  /** 供不同 Agent 后端按需接续业务会话。 */
  public readonly agentHistory: AgentHistoryStore;
  /** 管理加密的模型密钥、模型路由和订阅。 */
  public readonly models: ModelStore;
  /** 实验台的任务、比赛和事件记录。 */
  public readonly agentRuns: AgentRunStore;
  readonly #extensions = new Map<string, SqliteExtension>();
  #initialized = false;

  /** 根据数据库文件路径打开 SQLite 数据库。 */
  public constructor(filePath: string) {
    this.#database = new SQLITE_DATABASE_CONSTRUCTOR(filePath);
    this.#database.exec(ENABLE_FOREIGN_KEYS_SQL);
    this.llmChat = new LLMChatStore(this.#database);
    this.agentHistory = new AgentHistoryStore(this.#database);
    this.models = new ModelStore(this.#database, filePath);
    this.agentRuns = new AgentRunStore(this.#database);
    for (const [name, factory] of sqliteExtensionFactories) this.registerExtension(name, factory);
  }

  /** 核心表就绪后注册的扩展会立即初始化。 */
  public registerExtension(name: string, factory: SqliteExtensionFactory): void {
    if (this.#extensions.has(name)) throw new Error('SQLite 扩展已注册 ' + name);
    const extension = factory(this.#database);
    if (this.#initialized) extension.initialize?.();
    this.#extensions.set(name, extension);
  }

  /** 获取已注册扩展，未注册时明确失败。 */
  public extension<T extends SqliteExtension>(name: string): T {
    const extension = this.#extensions.get(name);
    if (!extension) throw new Error(`SQLite extension is not registered: ${name}`);
    return extension as T;
  }

  /** 用户表就绪后再初始化所有依赖外键的存储。 */
  public initialize(): void {
    this.#database.exec(CREATE_USERS_TABLE_SQL);
    const columns = this.#database.prepare(CHECK_USER_COLUMNS_SQL).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'role')) {
      this.#database.exec(ADD_USER_ROLE_COLUMN_SQL);
    }
    if (!columns.some((column) => column.name === 'password_hash')) this.#database.exec(ADD_USER_PASSWORD_HASH_COLUMN_SQL);
    if (!columns.some((column) => column.name === 'nickname')) {
      this.#database.exec(ADD_USER_NICKNAME_COLUMN_SQL);
      this.#database.exec(BACKFILL_USER_NICKNAME_SQL);
    }
    if (!columns.some((column) => column.name === 'gender')) this.#database.exec(ADD_USER_GENDER_COLUMN_SQL);
    if (!columns.some((column) => column.name === 'bio')) this.#database.exec(ADD_USER_BIO_COLUMN_SQL);
    if (!columns.some((column) => column.name === 'avatar_path')) this.#database.exec(ADD_USER_AVATAR_COLUMN_SQL);
    if (!columns.some((column) => column.name === 'ai_base_id')) this.#database.exec(ADD_AI_BASE_COLUMN_SQL);
    this.llmChat.initialize();
    this.agentHistory.initialize();
    this.models.initialize();
    for (const extension of this.#extensions.values()) extension.initialize?.();
    this.agentRuns.initialize();
    this.#initialized = true;
    getLogManager().info(LOG_SOURCE_FILE, 'SQLite 用户和 Agent 任务表已就绪');
  }

  /** 确保登录临时 ID 信息表存在。 */
  public initializeLoginSessions(): void {
    this.#database.exec(CREATE_LOGIN_SESSIONS_TABLE_SQL);
    const columns = this.#database.prepare(CHECK_SESSION_COLUMN_SQL).all() as Array<{ name: string }>;
    const migratedLastAccess = !columns.some((column) => column.name === 'last_access_at');
    if (migratedLastAccess) {
      this.#database.exec(ADD_SESSION_LAST_ACCESS_COLUMN_SQL);
    }
    const { changes } = this.#database.prepare(BACKFILL_SESSION_LAST_ACCESS_SQL).run();
    getLogManager().info(LOG_SOURCE_FILE, 'SQLite 登录会话表已就绪', { migratedLastAccess, backfilledSessionCount: changes });
  }

  /** 按登录用户名查找用户；用户不存在时返回 undefined。 */
  public findUser(username: string): UserRow | undefined {
    return this.#database.prepare(FIND_USER_SQL).get(username) as UserRow | undefined;
  }

  /** 按用户编号读取用户资料。 */
  public findUserById(userId: number): UserRow | undefined {
    return this.#database.prepare(FIND_USER_BY_ID_SQL).get(userId) as UserRow | undefined;
  }

  /** 按用户编号读取密码哈希；用户不存在时返回 undefined，未设置时返回 null。 */
  public findUserPasswordHash(userId: number): string | null | undefined {
    const row = this.#database.prepare(FIND_USER_PASSWORD_HASH_SQL).get(userId) as { password_hash: string | null } | undefined;
    return row?.password_hash;
  }

  /** 创建带密码哈希的普通资料用户；登录名冲突时返回 undefined。 */
  public createUserWithPassword(username: string, role: EUserRole, passwordHash: string): UserRow | undefined {
    return this.#database.prepare(CREATE_USER_WITH_PASSWORD_SQL).get(
      username, passwordHash, role, username, DEFAULT_USER_GENDER,
    ) as UserRow | undefined;
  }

  /** 仅为尚未设置密码的用户初始化密码哈希，不改变会话。 */
  public initializeUserPassword(userId: number, passwordHash: string): void {
    this.#database.prepare(INITIALIZE_USER_PASSWORD_SQL).run(passwordHash, userId);
  }

  /** 原子更新密码并撤销其他会话；用户不存在时返回 false。 */
  public updateUserPassword(userId: number, passwordHash: string, keepSessionId?: string): boolean {
    this.#database.exec('BEGIN');
    let revoked: string[];
    try {
      const { changes } = this.#database.prepare(UPDATE_USER_PASSWORD_SQL).run(passwordHash, userId);
      if (changes === 0) {
        this.#database.exec('COMMIT');
        return false;
      }
      revoked = this.removeUserSessions(userId, keepSessionId);
      this.#database.exec('COMMIT');
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    }
    for (const token of revoked) notifySessionRevoked(token);
    return true;
  }

  /** 更新用户身份；AI 和 Bot 会话会撤销，非 AI 账户的模型路由会清除。 */
  public updateUserRole(userId: number, role: EUserRole): boolean {
    this.#database.exec('BEGIN');
    let revoked: string[] = [];
    try {
      const { changes } = this.#database.prepare(UPDATE_USER_ROLE_SQL).run(role, userId);
      if (changes === 0) {
        this.#database.exec('COMMIT');
        return false;
      }
      if (role === EUserRole.AIAgent || role === EUserRole.Bot) revoked = this.removeUserSessions(userId);
      if (role !== EUserRole.AIAgent) this.models.clearRoutes(userId);
      this.#database.exec('COMMIT');
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    }
    for (const token of revoked) notifySessionRevoked(token);
    return true;
  }

  /** 更新用户可编辑的个人资料。 */
  public updateUserProfile(userId: number, nickname: string, gender: string, bio: string): void {
    this.#database.prepare(UPDATE_PROFILE_SQL).run(nickname, gender, bio, userId);
  }

  /** 更新用户头像相对路径。 */
  public updateUserAvatar(userId: number, avatarPath: string): void {
    this.#database.prepare(UPDATE_AVATAR_SQL).run(avatarPath, userId);
  }

  /** 创建指定身份的用户并返回记录。 */
  public createUser(username: string, role: EUserRole, profile?: NewUserProfile): UserRow {
    const user = this.#database.prepare(CREATE_USER_SQL).get(
      username, role, profile?.nickname ?? username, profile?.gender ?? DEFAULT_USER_GENDER, profile?.avatarPath ?? null, profile?.aiBaseId ?? null,
    ) as UserRow | undefined;
    if (user === undefined) {
      throw new Error('Created user could not be loaded from the database');
    }
    getLogManager().info(LOG_SOURCE_FILE, '用户记录已创建', { userId: user.id, role });
    return user;
  }

  /** 列出所有用户及其身份。 */
  public listUsers(): UserRow[] {
    return this.#database.prepare(LIST_USERS_SQL).all() as UserRow[];
  }

  /** 删除用户及其全部会话。 */
  public deleteUser(userId: number): void {
    this.#database.exec('BEGIN');
    let removedSessionCount = 0;
    let removedUserCount = 0;
    try {
      removedSessionCount = this.#database.prepare(DELETE_USER_SESSIONS_SQL).run(userId).changes;
      for (const extension of this.#extensions.values()) extension.deleteUserData?.(userId);
      removedUserCount = this.#database.prepare(DELETE_USER_SQL).run(userId).changes;
      this.#database.exec('COMMIT');
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    }
    if (removedUserCount) notifyUserDeleted(userId);
    getLogManager().info(LOG_SOURCE_FILE, '用户删除操作已完成', { userId, removedUserCount, removedSessionCount });
  }

  /** 清除指定用户的全部会话。 */
  public clearUserSessions(userId: number): void {
    const revoked = this.removeUserSessions(userId);
    for (const token of revoked) notifySessionRevoked(token);
    getLogManager().info(LOG_SOURCE_FILE, '用户会话清理操作已完成', { userId, removedSessionCount: revoked.length });
  }

  /** 返回实际删除的会话，事务调用方在提交后通知房间服务。 */
  private removeUserSessions(userId: number, keepSessionId?: string): string[] {
    const sql = keepSessionId === undefined ? DELETE_USER_SESSIONS_SQL : DELETE_OTHER_USER_SESSIONS_SQL;
    const ids = keepSessionId === undefined ? [userId] : [userId, keepSessionId];
    const rows = this.#database.prepare(`${sql} RETURNING id`).all(...ids) as Array<{ id: string }>;
    return rows.map(({ id }) => id);
  }

  /** 清空并重新创建登录和用户数据表。 */
  public resetDatabase(): void {
    const deletedUsers = this.listUsers();
    this.llmChat.reset();
    this.agentHistory.reset();
    this.models.reset();
    for (const extension of this.#extensions.values()) extension.reset?.();
    this.agentRuns.reset();
    this.#database.exec(DROP_SESSIONS_TABLE_SQL);
    this.#database.exec(DROP_USERS_TABLE_SQL);
    this.initialize();
    this.initializeLoginSessions();
    for (const { id } of deletedUsers) notifyUserDeleted(id);
    getLogManager().info(LOG_SOURCE_FILE, 'SQLite 数据库已重置');
  }

  /** @deprecated 将上次进程遗留的任务恢复为终态。 新代码请使用 agentRuns。 */
  public interruptAgentRuns(...args: Parameters<AgentRunStore['interruptAgentRuns']>) {
    return this.agentRuns.interruptAgentRuns(...args);
  }
  /** @deprecated 为已校验的游戏和 AI 用户一并保存任务和参数快照。 新代码请使用 agentRuns。 */
  public createAgentRun(...args: Parameters<AgentRunStore['createAgentRun']>) {
    return this.agentRuns.createAgentRun(...args);
  }
  /** @deprecated 在同一事务中登记一组 Agent，避免只创建一部分席位。 新代码请使用 agentRuns。 */
  public createAgentRuns(...args: Parameters<AgentRunStore['createAgentRuns']>) {
    return this.agentRuns.createAgentRuns(...args);
  }
  /** @deprecated 切换候选后让任务详情反映实际连接，快照只含业务信息。 新代码请使用 agentRuns。 */
  public updateAgentModel(...args: Parameters<AgentRunStore['updateAgentModel']>) {
    return this.agentRuns.updateAgentModel(...args);
  }
  /** @deprecated 强制限定在发起者的记录中查询。 新代码请使用 agentRuns。 */
  public findAgentRun(...args: Parameters<AgentRunStore['findAgentRun']>) {
    return this.agentRuns.findAgentRun(...args);
  }
  /** @deprecated 按需读取发起者任务的原始参数快照。 新代码请使用 agentRuns。 */
  public findAgentRunInput(...args: Parameters<AgentRunStore['findAgentRunInput']>) {
    return this.agentRuns.findAgentRunInput(...args);
  }
  /** @deprecated 分页返回用户的任务。 新代码请使用 agentRuns。 */
  public listAgentRuns(...args: Parameters<AgentRunStore['listAgentRuns']>) {
    return this.agentRuns.listAgentRuns(...args);
  }
  /** @deprecated 分页读取发起者的比赛，包括升级前已归档的记录。 新代码请使用 agentRuns。 */
  public listAgentMatches(...args: Parameters<AgentRunStore['listAgentMatches']>) {
    return this.agentRuns.listAgentMatches(...args);
  }
  /** @deprecated 标记任务为运行中。 新代码请使用 agentRuns。 */
  public startAgentRun(...args: Parameters<AgentRunStore['startAgentRun']>) {
    return this.agentRuns.startAgentRun(...args);
  }
  /** @deprecated 在最终回复前记录已落盘的提交，服务器重启后仍可恢复。 新代码请使用 agentRuns。 */
  public saveAgentSubmission(...args: Parameters<AgentRunStore['saveAgentSubmission']>) {
    return this.agentRuns.saveAgentSubmission(...args);
  }
  /** @deprecated 记录任务终态、已提交源码的哈希及冻结的倒计时读数。 新代码请使用 agentRuns。 */
  public finishAgentRun(...args: Parameters<AgentRunStore['finishAgentRun']>) {
    return this.agentRuns.finishAgentRun(...args);
  }
  /** @deprecated 附加任务记录，用户被删除后不再写入已清理的任务。 新代码请使用 agentRuns。 */
  public appendAgentEvent(...args: Parameters<AgentRunStore['appendAgentEvent']>) {
    return this.agentRuns.appendAgentEvent(...args);
  }
  /** @deprecated 按事件游标增量读取任务记录。调用方应先检查任务归属。 新代码请使用 agentRuns。 */
  public listAgentEvents(...args: Parameters<AgentRunStore['listAgentEvents']>) {
    return this.agentRuns.listAgentEvents(...args);
  }

  /** 保存用户对应的临时登录 ID。 */
  public createLoginSession(sessionId: string, userId: number): void {
    this.#database.prepare(CREATE_SESSION_SQL).run(sessionId, userId);
  }

  /** 按临时登录 ID 查询其登录记录。 */
  public findLoginSession(sessionId: string): LoginSessionRow | undefined {
    return this.#database.prepare(FIND_SESSION_SQL).get(sessionId) as LoginSessionRow | undefined;
  }

  /** 查询指定用户的全部登录令牌及其访问时间。 */
  public findUserLoginSessions(userId: number): UserSessionActivity[] {
    return this.#database.prepare(FIND_USER_SESSIONS_SQL).all(userId) as UserSessionActivity[];
  }

  /** 删除指定的登录临时 ID。 */
  public deleteLoginSession(sessionId: string): void {
    if (this.#database.prepare(DELETE_SESSION_SQL).run(sessionId).changes) notifySessionRevoked(sessionId);
  }

  /** 同一账号的两个令牌入同一房间时，原子删除较早创建的令牌。 */
  public revokeOlderRoomSession(userId: number, firstToken: string, secondToken: string): string | undefined {
    const revoked = this.#database.prepare(DELETE_OLDER_ROOM_SESSION_SQL).get(userId, firstToken, secondToken) as { id: string } | undefined;
    return revoked?.id;
  }

  /** 更新指定登录临时 ID 的最后访问时间。 */
  public updateLoginSessionAccess(sessionId: string): void {
    this.#database.prepare(UPDATE_SESSION_ACCESS_SQL).run(sessionId);
  }

  /** 关闭数据库连接。 */
  public close(): void {
    this.#database.close();
    getLogManager().info(LOG_SOURCE_FILE, 'SQLite 数据库连接已关闭');
  }
}

let sqliteManager: SqliteManager | undefined;

/** 在 SQLite 启动前或运行中注册业务扩展。 */
function registerSqliteExtension(name: string, factory: SqliteExtensionFactory): void {
  if (!name.trim()) throw new Error('SQLite 扩展名不能为空');
  const existing = sqliteExtensionFactories.get(name);
  if (existing === factory) return;
  if (existing) throw new Error('SQLite 扩展已注册 ' + name);
  sqliteManager?.registerExtension(name, factory);
  sqliteExtensionFactories.set(name, factory);
}

/** 使用给定数据库路径创建并初始化唯一 SQLite 管理器。 */
function initializeSqliteManager(filePath: string): void {
  if (sqliteManager !== undefined) throw new Error('SqliteManager has already been initialized');
  const manager = new SqliteManager(filePath);
  manager.initialize();
  sqliteManager = manager;
}

/** 获取已初始化的唯一 SQLite 管理器。 */
function getSqliteManager(): SqliteManager {
  if (sqliteManager === undefined) throw new Error('SqliteManager has not been initialized');
  return sqliteManager;
}

export { initializeSqliteManager, getSqliteManager, registerSqliteExtension };
export type { SqliteManager, AgentRunRow };
