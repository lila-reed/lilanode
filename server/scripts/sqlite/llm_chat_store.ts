import type { SqliteDatabase } from './connection_types.js';

/** 当前对话下一次生成时使用的设置。 */
export interface LLMChatSettings {
  /** 生成回复的 AI 用户数据库标识，旧设置无法确定时使用 0。 */
  aiUserId: number;
  /** 当前对话的系统提示词。 */
  prompt: string;
  /** 是否允许本次对话按需联网检索，未指定时关闭。 */
  webSearch?: boolean;
  /** 对话选用的搜索连接编号。 */
  searchEntryId?: string;
  /** 对话每轮允许的搜索调用次数。 */
  searchMaxCalls?: number;
  /** 覆盖供应商默认温度。 */
  temperature?: number;
  /** 覆盖供应商默认核采样阈值。 */
  topP?: number;
  /** 覆盖供应商默认输出词元数。 */
  maxOutputTokens?: number;
}

/** 聊天列表所需的字段。 */
interface LLMChatSummary {
  /** 对话 ID。 */
  id: string;
  /** 取自首条用户消息的标题。 */
  title: string;
  /** 最后活动的 ISO 时间戳。 */
  updatedAt: string;
}

/** 消息树中的一条消息。 */
export interface LLMChatMessage {
  /** 消息 ID，用于定位同一对话中的上下文。 */
  id: number;
  /** 父消息 ID，根消息为空。 */
  parentId: number | null;
  /** 上次在该消息下选择的子消息。 */
  selectedChildId: number | null;
  /** 消息的发送方。 */
  role: 'user' | 'assistant';
  /** 发送给用户或模型的正文。 */
  content: string;
  /** 本条模型回复实际使用的供应商。 */
  provider: string | null;
  /** 本条模型回复实际使用的模型。 */
  model: string | null;
  /** 生成本条回复的 AI 用户 ID 快照。 */
  aiUserId: number | null;
  /** 生成本条回复的 AI 用户名称快照。 */
  aiName: string | null;
}

/** 当前对话状态与所有消息分支。 */
export interface LLMChat extends LLMChatSummary {
  /** 当前选择的分支末尾，空对话为空。 */
  activeLeafId: number | null;
  /** 当前对话设置。 */
  settings: LLMChatSettings;
  /** 按写入顺序排列的消息树节点。 */
  messages: LLMChatMessage[];
}

const NEW_CHAT_TITLE = '新对话';
const CHAT_TITLE_LENGTH = 38;
const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const SUMMARY_COLUMNS = 'id, title, updated_at AS updatedAt';
const MESSAGE_COLUMNS = 'id, parent_id AS parentId, selected_child_id AS selectedChildId, role, content, provider, model';
const MESSAGE_SNAPSHOT_COLUMNS = `${MESSAGE_COLUMNS}, ai_user_id AS aiUserId, ai_name AS aiName`;
const CREATE_SQL = `
  CREATE TABLE IF NOT EXISTS llm_chats (
    id TEXT PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    settings TEXT NOT NULL,
    active_leaf_id INTEGER,
    updated_at TEXT NOT NULL DEFAULT (${NOW_SQL})
  );
  CREATE INDEX IF NOT EXISTS llm_chats_owner_activity ON llm_chats(owner_id, updated_at DESC);
  CREATE TABLE IF NOT EXISTS llm_chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL REFERENCES llm_chats(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES llm_chat_messages(id),
    selected_child_id INTEGER,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    provider TEXT,
    model TEXT
  );
  CREATE INDEX IF NOT EXISTS llm_chat_messages_chat ON llm_chat_messages(chat_id, id);
  CREATE INDEX IF NOT EXISTS llm_chat_messages_parent ON llm_chat_messages(chat_id, parent_id, id);
`;
const DROP_SQL = 'DROP TABLE IF EXISTS llm_chat_messages; DROP TABLE IF EXISTS llm_chats;';
const REMEMBER_BRANCH_SQL = `
  WITH RECURSIVE path(id, parent_id) AS (
    SELECT id, parent_id FROM llm_chat_messages WHERE id = ?
    UNION ALL
    SELECT parent.id, parent.parent_id FROM llm_chat_messages AS parent JOIN path ON parent.id = path.parent_id
  )
  UPDATE llm_chat_messages
  SET selected_child_id = (SELECT id FROM path WHERE parent_id = llm_chat_messages.id)
  WHERE id IN (SELECT parent_id FROM path WHERE parent_id IS NOT NULL)
`;
const DELETE_BRANCH_SQL = `
  WITH RECURSIVE branch(id) AS (
    SELECT ? AS id
    UNION ALL
    SELECT child.id FROM llm_chat_messages AS child JOIN branch ON child.parent_id = branch.id
    WHERE child.chat_id = ?
  )
  DELETE FROM llm_chat_messages WHERE chat_id = ? AND id IN (SELECT id FROM branch)
  RETURNING id
`;

/** 由首条根消息生成历史列表中使用的标题。 */
function titleFrom(content: string | undefined): string {
  return content ? Array.from(content.trim().replace(/\s+/g, ' ')).slice(0, CHAT_TITLE_LENGTH).join('') : NEW_CHAT_TITLE;
}

/** 在应用的用户数据库中保存对话与消息分支。 */
export class LLMChatStore {
  /** 复用 SQLite 管理器的数据库连接。 */
  readonly #database: SqliteDatabase;

  /** 绑定模块内部连接。 */
  constructor(database: SqliteDatabase) { this.#database = database; }

  /** 创建聊天表及索引。 */
  initialize(): void {
    this.#database.exec(CREATE_SQL);
    const columns = this.#database.prepare('PRAGMA table_info(llm_chat_messages)').all() as Array<{ name: string }>;
    if (!columns.some(({ name }) => name === 'ai_user_id')) this.#database.exec('ALTER TABLE llm_chat_messages ADD COLUMN ai_user_id INTEGER');
    if (!columns.some(({ name }) => name === 'ai_name')) this.#database.exec('ALTER TABLE llm_chat_messages ADD COLUMN ai_name TEXT');
  }

  /** 清除聊天表，供数据库重置流程调用。 */
  reset(): void {
    this.#database.exec(DROP_SQL);
  }

  /** 列出该用户的对话摘要。 */
  list(ownerId: number): LLMChatSummary[] {
    return this.#database.prepare(`SELECT ${SUMMARY_COLUMNS} FROM llm_chats WHERE owner_id = ? ORDER BY updated_at DESC, rowid DESC`)
      .all(ownerId) as LLMChatSummary[];
  }

  /** 读取指定用户的聊天以及完整的消息树。 */
  get(ownerId: number, id: string): LLMChat | undefined {
    const row = this.#database.prepare(`SELECT ${SUMMARY_COLUMNS}, active_leaf_id AS activeLeafId, settings
      FROM llm_chats WHERE owner_id = ? AND id = ?`).get(ownerId, id) as
      (Omit<LLMChat, 'messages' | 'settings'> & { settings: string }) | undefined;
    if (!row) return undefined;
    const messages = this.#database.prepare(`SELECT ${MESSAGE_SNAPSHOT_COLUMNS} FROM llm_chat_messages WHERE chat_id = ? ORDER BY id`)
      .all(id) as LLMChatMessage[];
    const storedSettings = JSON.parse(row.settings) as Partial<LLMChatSettings>;
    // 旧对话保留分支和模型来源，未指定 AI 用户时要求在页面上重新选择。
    const settings: LLMChatSettings = {
      aiUserId: Number.isSafeInteger(storedSettings.aiUserId) ? storedSettings.aiUserId! : 0,
      prompt: storedSettings.prompt ?? '',
      ...(typeof storedSettings.searchEntryId === 'string' ? { searchEntryId: storedSettings.searchEntryId } : {}),
      ...(Number.isSafeInteger(storedSettings.searchMaxCalls) ? { searchMaxCalls: storedSettings.searchMaxCalls } : {}),
      ...(typeof storedSettings.webSearch === 'boolean' ? { webSearch: storedSettings.webSearch } : {}),
      ...(storedSettings.temperature === undefined ? {} : { temperature: storedSettings.temperature }),
      ...(storedSettings.topP === undefined ? {} : { topP: storedSettings.topP }),
      ...(storedSettings.maxOutputTokens === undefined ? {} : { maxOutputTokens: storedSettings.maxOutputTokens }),
    };
    return { ...row, settings, messages };
  }

  /** 为用户新建一个空对话。 */
  create(ownerId: number, id: string, settings: LLMChatSettings): void {
    this.#database.prepare('INSERT INTO llm_chats (id, owner_id, title, settings) VALUES (?, ?, ?, ?)')
      .run(id, ownerId, NEW_CHAT_TITLE, JSON.stringify(settings));
  }

  /** 复制指定路径，重新分配消息 ID 并在新对话中选中末尾。 */
  fork(ownerId: number, id: string, path: readonly LLMChatMessage[], settings: LLMChatSettings): void {
    this.transaction(() => {
      this.create(ownerId, id, settings);
      let leafId: number | null = null;
      for (const { role, content, provider, model, aiUserId, aiName } of path) {
        leafId = this.insertMessage(id, { parentId: leafId, role, content, provider, model, aiUserId, aiName });
      }
      this.#database.prepare('UPDATE llm_chats SET title = ?, active_leaf_id = ? WHERE id = ?')
        .run(titleFrom(path[0]?.content), leafId, id);
      if (leafId !== null) this.rememberBranch(leafId);
    });
  }

  /** 修改指定消息的正文，保留消息 ID、模型来源及所有后续消息。 */
  editMessage(chat: LLMChat, message: LLMChatMessage, content: string): void {
    this.transaction(() => {
      this.#database.prepare('UPDATE llm_chat_messages SET content = ? WHERE chat_id = ? AND id = ?')
        .run(content, chat.id, message.id);
      const title = message.parentId === null ? this.readTitle(chat.id) : chat.title;
      this.#database.prepare(`UPDATE llm_chats SET title = ?, updated_at = ${NOW_SQL} WHERE id = ?`).run(title, chat.id);
    });
  }

  /** 删除目标子树，修复当前分支和父消息保存的分支选择。 */
  deleteMessage(chat: LLMChat, message: LLMChatMessage): void {
    this.transaction(() => {
      const removed = this.#database.prepare(DELETE_BRANCH_SQL).all(message.id, chat.id, chat.id) as Array<{ id: number }>;
      this.#database.prepare('UPDATE llm_chat_messages SET selected_child_id = NULL WHERE id = ? AND selected_child_id = ?')
        .run(message.parentId, message.id);
      const activeRemoved = removed.some(({ id }) => id === chat.activeLeafId);
      const leafId = activeRemoved ? this.survivingLeaf(chat.id, message.parentId) : chat.activeLeafId;
      const title = message.parentId === null ? this.readTitle(chat.id) : chat.title;
      this.#database.prepare(`UPDATE llm_chats SET title = ?, active_leaf_id = ?, updated_at = ${NOW_SQL} WHERE id = ?`)
        .run(title, leafId, chat.id);
      if (activeRemoved && leafId !== null) this.rememberBranch(leafId);
    });
  }

  /** 删除当前账户的对话，由外键删除其中的全部消息。 */
  deleteChat(ownerId: number, id: string): void {
    this.#database.prepare('DELETE FROM llm_chats WHERE owner_id = ? AND id = ?').run(ownerId, id);
  }

  /** 保存下一次请求使用的对话设置。 */
  updateSettings(id: string, settings: LLMChatSettings): void {
    this.#database.prepare('UPDATE llm_chats SET settings = ? WHERE id = ?').run(JSON.stringify(settings), id);
  }

  /** 保存用户当前选择的聊天分支。 */
  select(id: string, leafId: number): void {
    this.transaction(() => {
      this.#database.prepare('UPDATE llm_chats SET active_leaf_id = ? WHERE id = ?').run(leafId, id);
      this.rememberBranch(leafId);
    });
  }

  /** 原子地登记用户消息、设置与新分支。 */
  appendUser(chat: LLMChat, parentId: number | null, content: string, settings: LLMChatSettings): number {
    const title = chat.messages.length ? chat.title : titleFrom(content);
    return this.transaction(() => {
      const id = this.insertMessage(chat.id, { parentId, role: 'user', content, provider: null, model: null, aiUserId: null, aiName: null });
      this.#database.prepare(`UPDATE llm_chats SET title = ?, settings = ?, active_leaf_id = ?, updated_at = ${NOW_SQL} WHERE id = ?`)
        .run(title, JSON.stringify(settings), id, chat.id);
      this.rememberBranch(id);
      return id;
    });
  }

  /** 保存回复。若请求期间还在同一分支，同时将其选为新的末尾。 */
  appendReply(chatId: string, parentId: number, content: string, provider: string, model: string,
    aiUserId: number, aiName: string, previousLeafId: number | null): void {
    this.transaction(() => {
      const id = this.insertMessage(chatId, { parentId, role: 'assistant', content, provider, model, aiUserId, aiName });
      const active = this.#database.prepare(`UPDATE llm_chats SET updated_at = ${NOW_SQL},
        active_leaf_id = CASE WHEN active_leaf_id IS ? THEN ? ELSE active_leaf_id END WHERE id = ?
        RETURNING active_leaf_id AS leafId`).get(previousLeafId, id, chatId) as { leafId: number | null };
      if (active.leafId === id) this.rememberBranch(id);
    });
  }

  /** 读取最早保留的根消息作为标题来源。 */
  private readTitle(chatId: string): string {
    const first = this.#database.prepare('SELECT content FROM llm_chat_messages WHERE chat_id = ? AND parent_id IS NULL ORDER BY id LIMIT 1')
      .get(chatId) as { content: string } | undefined;
    return titleFrom(first?.content);
  }

  /** 删除后沿仍存在的分支前进，优先恢复该分支保存的选择。 */
  private survivingLeaf(chatId: string, parentId: number | null): number | null {
    const selectChild = this.#database.prepare(`SELECT id, selected_child_id AS selectedChildId
      FROM llm_chat_messages WHERE chat_id = ? AND parent_id IS ? ORDER BY (id IS ?) DESC, id DESC LIMIT 1`);
    let leafId = parentId;
    let preferredId: number | null = null;
    for (;;) {
      const child = selectChild.get(chatId, leafId, preferredId) as Pick<LLMChatMessage, 'id' | 'selectedChildId'> | undefined;
      if (!child) return leafId;
      leafId = child.id;
      preferredId = child.selectedChildId;
    }
  }

  /** 记录路径上的分支选择，保留其他子树上次的选择。 */
  private rememberBranch(leafId: number): void {
    this.#database.prepare(REMEMBER_BRANCH_SQL).run(leafId);
  }

  /** 保存节点并返回生成的消息 ID。 */
  private insertMessage(chatId: string, message: Omit<LLMChatMessage, 'id' | 'selectedChildId'>): number {
    const { parentId, role, content, provider, model, aiUserId, aiName } = message;
    const row = this.#database.prepare(`INSERT INTO llm_chat_messages (chat_id, parent_id, role, content, provider, model, ai_user_id, ai_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).get(chatId, parentId, role, content, provider, model, aiUserId, aiName) as { id: number };
    return row.id;
  }

  /** 保证消息及当前分支引用同时提交。 */
  private transaction<T>(work: () => T): T {
    this.#database.exec('BEGIN');
    try {
      const result = work();
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    }
  }
}
