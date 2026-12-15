import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { SqliteDatabase } from './connection_types.js';

/** AI 用户绑定的供应商和模型。 */
export interface ModelRoute {
  /** 模型服务商标识。 */
  provider: string;
  /** 模型标识。 */
  model: string;
}

/** 数据库中保存的加密 API Key。 */
interface EncryptedKeyRow {
  /** 加密后的密钥数据。 */
  encrypted_key: string;
}

/** 数据库中保存的模型路由。 */
interface ModelRouteRow {
  /** 服务商标识。 */
  provider: string;
  /** 模型标识。 */
  model: string;
}

/** 数据库中的 API Key 公共信息。 */
interface ModelKeyRow {
  /** API Key 记录编号。 */
  id: number;
  /** 服务商标识。 */
  provider: string;
  /** 创建时间。 */
  created_at: string;
  /** 创建者用户编号；用户删除后为空。 */
  admin_id: number | null;
}

/** 数据库中的订阅信息。 */
interface SubscriptionRow {
  /** 订阅编号。 */
  id: string;
  /** 订阅显示名称。 */
  name: string;
}

const CREATE_MODEL_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS model_api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,
    encrypted_key TEXT NOT NULL,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS model_api_keys_provider_id ON model_api_keys(provider, id);
  CREATE TABLE IF NOT EXISTS model_routes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    route_order INTEGER NOT NULL,
    PRIMARY KEY (user_id, provider, model),
    UNIQUE (user_id, route_order)
  );
  CREATE TABLE IF NOT EXISTS model_subscriptions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL
  );
`;
const SELECT_MODEL_KEYS_SQL = 'SELECT id, provider, created_at, admin_id FROM model_api_keys ORDER BY id';
const SELECT_MODEL_KEY_SQL = 'SELECT encrypted_key FROM model_api_keys WHERE id = ? AND provider = ?';
const SELECT_MODEL_ROUTES_SQL = 'SELECT provider, model FROM model_routes WHERE user_id = ? ORDER BY route_order';
const CHECK_AI_USER_SQL = "SELECT role FROM users WHERE id = ? AND role = 'ai_agent'";
const INSERT_MODEL_KEY_SQL = 'INSERT INTO model_api_keys(provider, encrypted_key, admin_id) VALUES (?, ?, ?)';
const INSERT_MODEL_ROUTE_SQL = 'INSERT INTO model_routes(user_id, provider, model, route_order) VALUES (?, ?, ?, ?)';
const KEY_FILE_SUFFIX = '.model-key';
const AES_ALGORITHM = 'aes-256-gcm';
const AES_KEY_BYTES = 32;
const AES_IV_BYTES = 12;
const AES_TAG_BYTES = 16;

/** 同步管理模型密钥、用户路由和订阅信息。 */
export class ModelStore {
  /** 供本存储读写的共享 SQLite 连接。 */
  readonly #database: SqliteDatabase;
  /** AES-256-GCM 使用的内存主密钥。 */
  private readonly encryptionKey: Buffer;

  /** 使用共享 SQLite 连接及数据库文件路径创建存储。 */
  public constructor(database: SqliteDatabase, databasePath: string) {
    this.#database = database;
    this.encryptionKey = databasePath === ':memory:' ? randomBytes(AES_KEY_BYTES) : this.loadOrCreateEncryptionKey(databasePath);
  }

  /** 创建模型存储所需的数据表。 */
  public initialize(): void {
    this.#database.exec(CREATE_MODEL_TABLES_SQL);
  }

  /** 删除模型相关数据表中的全部内容，保留文件加密密钥。 */
  public reset(): void {
    this.#database.exec('DROP TABLE IF EXISTS model_routes; DROP TABLE IF EXISTS model_subscriptions; DROP TABLE IF EXISTS model_api_keys;');
  }

  /** 保存 API Key 并返回记录编号。 */
  public addKey(provider: string, apiKey: string, adminId: number | null = null): number {
    const encrypted = this.encrypt(apiKey);
    const result = this.#database.prepare(INSERT_MODEL_KEY_SQL).run(provider, encrypted, adminId);
    return Number(result.lastInsertRowid);
  }

  /** 按添加顺序列出密钥的非敏感信息。 */
  public listKeys(): Array<{ id: number; provider: string; createdAt: string; adminId: number | null }> {
    const rows = this.#database.prepare(SELECT_MODEL_KEYS_SQL).all() as ModelKeyRow[];
    return rows.map(({ id, provider, created_at: createdAt, admin_id: adminId }) => ({ id, provider, createdAt, adminId }));
  }

  /** 删除指定密钥，不影响任何用户路由。 */
  public deleteKey(id: number): boolean {
    return this.#database.prepare('DELETE FROM model_api_keys WHERE id = ?').run(id).changes > 0;
  }

  /** 按添加顺序返回指定服务商的密钥编号。 */
  public keyIds(provider: string): number[] {
    const rows = this.#database.prepare('SELECT id FROM model_api_keys WHERE provider = ? ORDER BY id').all(provider) as Array<{ id: number }>;
    return rows.map(({ id }) => id);
  }

  /** 解密并返回指定服务商的密钥。 */
  public readKey(provider: string, id: number): string | undefined {
    const row = this.#database.prepare(SELECT_MODEL_KEY_SQL).get(id, provider) as EncryptedKeyRow | undefined;
    return row === undefined ? undefined : this.decrypt(row.encrypted_key);
  }

  /** 按保存顺序读取指定 AI 用户的模型路由。 */
  public listRoutes(userId: number): ModelRoute[] {
    const rows = this.#database.prepare(SELECT_MODEL_ROUTES_SQL).all(userId) as ModelRouteRow[];
    return rows.map(({ provider, model }) => ({ provider, model }));
  }

  /** 切换连接前核实 AI 用户仍有权使用这一条记录。 */
  public hasRoute(userId: number, route: ModelRoute): boolean {
    return this.#database.prepare(`
      SELECT 1 FROM model_routes r JOIN users u ON u.id = r.user_id
      WHERE u.id = ? AND u.role = 'ai_agent' AND r.provider = ? AND r.model = ?
    `).get(userId, route.provider, route.model) !== undefined;
  }

  /** 原子替换 AI 用户的模型路由并保持传入顺序。 */
  public setRoutes(userId: number, routes: ModelRoute[]): void {
    const user = this.#database.prepare(CHECK_AI_USER_SQL).get(userId);
    if (user === undefined) throw new Error('Model routes can only be set for AI users');
    const uniqueRoutes = new Set<string>();
    for (const route of routes) {
      const key = JSON.stringify([route.provider, route.model]);
      if (uniqueRoutes.has(key)) throw new Error('Duplicate model route');
      uniqueRoutes.add(key);
    }
    this.#database.exec('BEGIN');
    try {
      this.#database.prepare('DELETE FROM model_routes WHERE user_id = ?').run(userId);
      for (const [routeOrder, route] of routes.entries()) {
        this.#database.prepare(INSERT_MODEL_ROUTE_SQL).run(userId, route.provider, route.model, routeOrder);
      }
      this.#database.exec('COMMIT');
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    }
  }

  /** 删除指定用户的模型路由。 */
  public clearRoutes(userId: number): void {
    this.#database.prepare('DELETE FROM model_routes WHERE user_id = ?').run(userId);
  }

  /** 按订阅编号顺序列出订阅。 */
  public listSubscriptions(): Array<{ id: string; name: string }> {
    return this.#database.prepare('SELECT id, name FROM model_subscriptions ORDER BY rowid').all() as SubscriptionRow[];
  }

  /** 新增或更新订阅名称。 */
  public addSubscription(id: string, name: string): void {
    this.#database.prepare('INSERT INTO model_subscriptions(id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name').run(id, name);
  }

  /** 删除订阅，并同步清除其 codex 服务商路由。 */
  public deleteSubscription(id: string): boolean {
    this.#database.exec('BEGIN');
    try {
      const result = this.#database.prepare('DELETE FROM model_subscriptions WHERE id = ?').run(id);
      this.#database.prepare('DELETE FROM model_routes WHERE provider = ?').run(`codex:${id}`);
      this.#database.exec('COMMIT');
      return result.changes > 0;
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    }
  }

  /** 使用 AES-256-GCM 加密密钥并编码 nonce、tag 与密文。 */
  private encrypt(value: string): string {
    const iv = randomBytes(AES_IV_BYTES);
    const cipher = createCipheriv(AES_ALGORITHM, this.encryptionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
  }

  /** 验证认证标签并解密密钥。 */
  private decrypt(value: string): string {
    const payload = Buffer.from(value, 'base64');
    if (payload.length < AES_IV_BYTES + AES_TAG_BYTES) throw new Error('Stored model key is invalid');
    const iv = payload.subarray(0, AES_IV_BYTES);
    const tag = payload.subarray(AES_IV_BYTES, AES_IV_BYTES + AES_TAG_BYTES);
    const ciphertext = payload.subarray(AES_IV_BYTES + AES_TAG_BYTES);
    const decipher = createDecipheriv(AES_ALGORITHM, this.encryptionKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  /** 读取现有密钥文件，或以独占创建方式保存新密钥。 */
  private loadOrCreateEncryptionKey(databasePath: string): Buffer {
    const absolutePath = isAbsolute(databasePath) ? databasePath : resolve(databasePath);
    const keyPath = `${absolutePath}${KEY_FILE_SUFFIX}`;
    if (existsSync(keyPath)) return this.readEncryptionKey(keyPath);

    const existingKeys = this.hasStoredKeys();
    if (existingKeys) throw new Error('Model key file is missing while encrypted keys exist');
    const generatedKey = randomBytes(AES_KEY_BYTES);
    let fileDescriptor: number;
    try {
      fileDescriptor = openSync(keyPath, 'wx', 0o600);
    } catch (error) {
      if (existsSync(keyPath)) return this.readEncryptionKey(keyPath);
      throw error;
    }
    try {
      writeFileSync(fileDescriptor, generatedKey);
    } catch (error) {
      closeSync(fileDescriptor);
      try { unlinkSync(keyPath); } catch { /* 仅清理本次创建失败的密钥文件。 */ }
      throw error;
    }
    closeSync(fileDescriptor);
    return generatedKey;
  }

  /** 读取并验证 32 字节主密钥。 */
  private readEncryptionKey(keyPath: string): Buffer {
    const key = readFileSync(keyPath);
    if (key.length !== AES_KEY_BYTES) throw new Error('Model key file has an invalid size');
    return key;
  }

  /** 检查已有模型表中是否存在密文，避免错误生成新主密钥。 */
  private hasStoredKeys(): boolean {
    const tables = this.#database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'model_api_keys'").get();
    if (tables === undefined) return false;
    const row = this.#database.prepare('SELECT 1 AS found FROM model_api_keys LIMIT 1').get();
    return row !== undefined;
  }
}
