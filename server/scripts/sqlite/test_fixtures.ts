import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import type { SqliteDatabase } from './connection_types.js';
import { ModelStore } from './model_store.js';
import { LLMChatStore } from './llm_chat_store.js';

const REQUIRE = createRequire(import.meta.url);
const DATABASE_CONSTRUCTOR = REQUIRE('better-sqlite3') as new (path: string) => SqliteDatabase;

/** 建立带用户表和外键的测试数据库。 */
function createDatabase(path: string): SqliteDatabase {
  const database = new DATABASE_CONSTRUCTOR(path);
  database.exec('PRAGMA foreign_keys = ON; CREATE TABLE users(id INTEGER PRIMARY KEY, role TEXT NOT NULL);');
  database.prepare('INSERT INTO users(id, role) VALUES (?, ?)').run(1, 'ai_agent');
  database.prepare('INSERT INTO users(id, role) VALUES (?, ?)').run(2, 'ordinary_user');
  return database;
}

/** 创建尚无密码字段的旧版账户。 */
export function createLegacyDatabase(filename: string): void {
  const database = new DatabaseSync(filename);
  try {
    database.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO users (username, role) VALUES
        ('legacy-player', 'ordinary_user'),
        ('legacy-admin', 'super_administrator'),
        ('existing-player', 'ordinary_user');
    `);
  } finally {
    database.close();
  }
}

/** 读取指定测试账户的摘要，独立检查迁移和账户删除。 */
export function readPasswordHash(filename: string, username: string) {
  const database = new DatabaseSync(filename, { readOnly: true });
  try {
    return database.prepare('SELECT password_hash FROM users WHERE username = ?').get(username)?.password_hash;
  } finally {
    database.close();
  }
}

/** 打开模型测试库，支持关闭后重新验证持久化结果。 */
export function openModelFixture(path: string, reopen = false) {
  const database = reopen ? new DATABASE_CONSTRUCTOR(path) : createDatabase(path);
  try {
    if (reopen) database.exec('PRAGMA foreign_keys = ON');
    const models = new ModelStore(database, path);
    models.initialize();
    return { models, close: () => database.close() };
  } catch (error) {
    database.close();
    throw error;
  }
}

/** 构造缺少 AI 用户字段的旧版对话，交由测试触发升级。 */
export function createLegacyChatFixture() {
  const db = createDatabase(':memory:');
  try {
    const store = new LLMChatStore(db);
    store.initialize();
    db.exec('ALTER TABLE llm_chat_messages DROP COLUMN ai_user_id; ALTER TABLE llm_chat_messages DROP COLUMN ai_name;');
    const legacy = { prompt: 'test', provider: 'old', model: 'old-model', temperature: 0.5 };
    db.prepare('INSERT INTO llm_chats(id, owner_id, title, settings, active_leaf_id) VALUES (?, 2, ?, ?, 2)')
      .run('legacy', 'old question', JSON.stringify(legacy));
    db.exec(`
      INSERT INTO llm_chat_messages (id, chat_id, parent_id, selected_child_id, role, content, provider, model)
      VALUES (1, 'legacy', NULL, 2, 'user', 'old question', NULL, NULL),
             (2, 'legacy', 1, NULL, 'assistant', 'old reply', 'old', 'old-model');
    `);
    return { store, legacy, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
