import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getSqliteManager } from '../../sqlite/sqlite_manager.js';

/** 公共参数由管理员入口与旧版配置升级共用。 */
export const SEARCH_OPTIONS = z.object({
  maxCalls:z.int().min(1).max(16).default(2),
  engine:z.enum(['search_std','search_pro','search_pro_sogou','search_pro_quark']).default('search_std'),
  recency:z.enum(['noLimit','oneDay','oneWeek','oneMonth','oneYear']).default('noLimit'),
  domain:z.union([z.literal(''),z.hostname().max(253)]).default(''),
  intent:z.boolean().default(false),
  codexContextSize:z.enum(['low','medium','high']).default('medium'),
  codexCount:z.int().min(1).max(10).default(5),
});

/** 共用的搜索配置写入规则。 */
export const SEARCH_SETTINGS = z.strictObject({
  ...SEARCH_OPTIONS.shape,
  provider: z.enum(['codex', 'glm', 'off']),
  cached: z.boolean(),
  count: z.number().int().min(1).max(50),
  apiKey: z.string().trim().min(1).max(8192).regex(/^[!-~]+$/).optional(),
  clearKey: z.boolean().optional(),
 }).refine(value => value.engine!=='search_pro_sogou' || value.count%10===0)
  .refine(value => !(value.clearKey && value.apiKey !== undefined));

/** 管理端可见的网络搜索配置，不含密钥明文。 */
export interface SearchSettings extends z.infer<typeof SEARCH_OPTIONS> {
  /** 固定本次调用使用的搜索条目。 */
  entryId?: string;
  /** 当前搜索服务提供方。 */
  provider: 'codex' | 'glm' | 'off';
  /** 是否缓存搜索结果。 */
  cached: boolean;
  /** 是否已保存 GLM 搜索密钥。 */
  hasKey: boolean;
  /** 单次搜索结果条数。 */
  count: number;
}

/** 保存在 ModelStore 加密列中的搜索配置记录名。 */
const SETTINGS_PROVIDER = 'internal:search-settings';
/** 保存在 ModelStore 加密列中的 GLM 密钥记录名。 */
const KEY_PROVIDER = 'internal:glm-search-key';
/** 首次启动时采用的搜索默认值。 */
export const DEFAULT_SETTINGS: Omit<SearchSettings, 'hasKey'> = { ...SEARCH_OPTIONS.parse({}), provider: 'codex', cached: true, count: 5 };

/** 读取一个保存在 ModelStore 加密列中的 JSON 配置。 */
function readStoredSettings(): Omit<SearchSettings, 'hasKey'> {
  const models = getSqliteManager().models;
  const id = models.keyIds(SETTINGS_PROVIDER).at(-1);
  if (id === undefined) return { ...DEFAULT_SETTINGS };
  try {
    const value = JSON.parse(models.readKey(SETTINGS_PROVIDER, id) ?? '') as Partial<SearchSettings>;
    if ((value.provider === 'codex' || value.provider === 'glm' || value.provider === 'off') &&
      typeof value.cached === 'boolean' && Number.isInteger(value.count) && value.count! >= 1 && value.count! <= 50) {
      return { ...SEARCH_OPTIONS.parse(value), provider: value.provider, cached: value.cached, count: value.count! };
    }
  } catch { /* 损坏或旧版本配置采用默认值。 */ }
  return { ...DEFAULT_SETTINGS };
}

/** 多条搜索配置整体加密，单次写入同时切换参数和密钥。 */
export const SEARCH_ENTRIES = 'internal:search-entries';
export const SEARCH_ENTRY = z.strictObject({
  name: z.string().trim().min(1).max(64),
  settings: SEARCH_SETTINGS.refine(value => value.provider !== 'off' && !value.clearKey &&
    (value.provider === 'glm' || !value.apiKey)),
});

/** 仅在服务端解密的搜索条目。 */
interface StoredEntry {
  /** 稳定编号。 */
  id: string;
  /** 管理员指定的别名。 */
  name: string;
  /** 不含密钥的检索参数。 */
  settings: Omit<SearchSettings, 'hasKey' | 'entryId'>;
  /** 独立的 GLM 凭据。 */
  apiKey?: string;
}

/** 旧配置在首次编辑时转存，读取页面不写库。 */
function directory(): { entries: StoredEntry[]; activeId: string | null } {
  const models = getSqliteManager().models;
  const id = models.keyIds(SEARCH_ENTRIES).at(-1);
  if (id !== undefined) return JSON.parse(models.readKey(SEARCH_ENTRIES, id)!);
  const settings = readStoredSettings();
  const keyId = models.keyIds(KEY_PROVIDER).at(-1);
  const entries: StoredEntry[] = [];
  if (settings.provider === 'codex' || models.keyIds(SETTINGS_PROVIDER).length) {
    entries.push({ id: 'codex', name: 'Codex 订阅搜索', settings: { ...settings, provider: 'codex' } });
  }
  if (keyId !== undefined || settings.provider === 'glm') {
    entries.push({ id: 'glm', name: 'GLM 网络搜索', settings: { ...settings, provider: 'glm' },
      apiKey: keyId === undefined ? undefined : models.readKey(KEY_PROVIDER, keyId) });
  }
  return { entries, activeId: settings.provider === 'off' ? null : settings.provider };
}

/** 管理界面仅获得密钥是否存在。 */
export function searchEntries() {
  const { entries, activeId } = directory();
  return { activeId, entries: entries.map(({ id, name, settings, apiKey }) =>
    ({ id, name, settings: { ...settings, hasKey: !!apiKey } })) };
}

/** 对最新列表执行单项变更，删除当前条目时关闭搜索。 */
export function changeSearchEntry(adminId: number, change:
  | { action: 'save'; id?: string; value: z.infer<typeof SEARCH_ENTRY> }
  | { action: 'delete'; id: string }
  | { action: 'activate'; id: string | null }) {
  const data = directory();
  const entry = data.entries.find(item => item.id === change.id);
  if (change.id != null && !entry) return undefined;
  if (change.action === 'save') {
    const { apiKey, clearKey, ...settings } = change.value.settings;
    if (entry && entry.settings.provider !== settings.provider) return undefined;
    const key = apiKey ?? entry?.apiKey;
    if (settings.provider === 'glm' && !key) return undefined;
    const next = { id: entry?.id ?? randomUUID(), name: change.value.name, settings, apiKey: key };
    if (entry) Object.assign(entry, next);
    else data.entries.push(next);
  } else if (change.action === 'activate') {
    if (entry?.settings.provider === 'glm' && !entry.apiKey) return undefined;
    data.activeId = change.id;
  } else {
    data.entries = data.entries.filter(item => item.id !== change.id);
    if (data.activeId === change.id) data.activeId = null;
  }
  const models = getSqliteManager().models;
  const previous = [SEARCH_ENTRIES, SETTINGS_PROVIDER, KEY_PROVIDER].flatMap(provider => models.keyIds(provider));
  models.addKey(SEARCH_ENTRIES, JSON.stringify(data), adminId);
  for (const id of previous) models.deleteKey(id);
  return searchEntries();
}

/** 同步返回当前启用项，关闭时不回退到其他服务。 */
export function searchSettings(): SearchSettings {
  const models = getSqliteManager().models;
  if (models.keyIds(SEARCH_ENTRIES).length) {
    const { activeId, entries } = searchEntries();
    const entry = entries.find(item => item.id === activeId);
    return entry ? { ...entry.settings, entryId: entry.id } : { ...DEFAULT_SETTINGS, provider: 'off', hasKey: false };
  }
  return { ...readStoredSettings(), hasKey: models.keyIds(KEY_PROVIDER).length > 0 };
}

/** 读取供服务端 GLM 搜索调用使用的已解密密钥。 */
export function readGlmSearchKey(entryId?: string): string | undefined {
  if (entryId || getSqliteManager().models.keyIds(SEARCH_ENTRIES).length) {
    const { activeId, entries } = directory();
    return entries.find(item => item.id === (entryId ?? activeId) && item.settings.provider === 'glm')?.apiKey;
  }
  const models = getSqliteManager().models;
  const id = models.keyIds(KEY_PROVIDER).at(-1);
  return id === undefined ? undefined : models.readKey(KEY_PROVIDER, id);
}

/** 保存设置与密钥更新；密钥为空时保留旧值，clearKey 显式删除旧值。 */
export function saveSearchSettings(value: Omit<SearchSettings, 'hasKey'>, options: { apiKey?: string; clearKey?: boolean; adminId: number | null }): SearchSettings {
  const models = getSqliteManager().models;
  const oldSettings = models.keyIds(SETTINGS_PROVIDER);
  models.addKey(SETTINGS_PROVIDER, JSON.stringify(value), options.adminId);
  for (const id of oldSettings) models.deleteKey(id);
  if (options.clearKey) {
    for (const id of models.keyIds(KEY_PROVIDER)) models.deleteKey(id);
  } else if (options.apiKey !== undefined) {
    const oldKeys = models.keyIds(KEY_PROVIDER);
    models.addKey(KEY_PROVIDER, options.apiKey, options.adminId);
    for (const id of oldKeys) models.deleteKey(id);
  }
  return searchSettings();
}
