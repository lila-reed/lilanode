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

/** 同步返回搜索设置快照；密钥只以 hasKey 状态暴露。 */
export function searchSettings(): SearchSettings {
  const models = getSqliteManager().models;
  return { ...readStoredSettings(), hasKey: models.keyIds(KEY_PROVIDER).length > 0 };
}

/** 读取供服务端 GLM 搜索调用使用的已解密密钥。 */
export function readGlmSearchKey(): string | undefined {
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
