import accounts from '../../config/agents/codex_accounts.json' with { type: 'json' };
import { CODEX_ACCOUNTS } from './codex_account_schema.js';
import { getSqliteManager } from '../sqlite/sqlite_manager.js';
import { EUserRole } from '../sqlite/user.data.js';
import type { LLMConfig } from '../llm_apis/config.js';

/** 订阅使用独立的 ID 空间，永远不按普通服务商查找 API Key。 */
export const SUBSCRIPTION_PREFIX = 'codex:';
/** 保留 CLI 自动选择模型的语义。 */
export const DEFAULT_SUBSCRIPTION_MODEL = 'default';

const CONFIGURED = CODEX_ACCOUNTS.parse(accounts).filter(account => account.webEnabled);

/** 管理页面和运行时共用订阅目录。未公开的本机账号不进入网站，设备登录仍由数据库管理。 */
export function webSubscriptions() {
  const subscriptions = new Map(getSqliteManager().models.listSubscriptions().map(({ id, name }) =>
    [id, { id, name, configured: false, defaultModel: DEFAULT_SUBSCRIPTION_MODEL }]));
  for (const { id, name, model } of CONFIGURED) {
    subscriptions.set(id, { id, name, configured: true, defaultModel: model ?? DEFAULT_SUBSCRIPTION_MODEL });
  }
  return subscriptions;
}

/** 只在服务端使用的连接候选，不携带凭据。 */
export interface ModelCandidate {
  /** 服务商或订阅标识。 */
  provider: string;
  /** 管理员配置的模型名。 */
  model: string;
  /** API 凭据的内部主键。 */
  keyId?: number;
  /** 仅订阅存在的登录目录标识和别名。 */
  subscription?: { /** 本机标识。 */ id: string; /** 账户别名。 */ name: string };
}

/** 外层遵守 AI 用户记录顺序，内层遵守密钥添加顺序。 */
export function modelCandidates(catalog: LLMConfig, aiUserId: number, runtime: 'chat' | 'mastra' | 'codex'): ModelCandidate[] {
  const db = getSqliteManager();
  if (db.findUserById(aiUserId)?.role !== EUserRole.AIAgent) return [];
  return routeCandidates(catalog, db.models.listRoutes(aiUserId), runtime);
}

/** 由调用方提供已经授权的模型路由，密钥直接按服务商解析。 */
export function routeCandidates(catalog: LLMConfig, routes: readonly { provider: string; model: string }[], runtime: 'chat' | 'mastra' | 'codex'): ModelCandidate[] {
  const db = getSqliteManager();
  const subscriptions = runtime === 'codex' ? webSubscriptions() : undefined;
  const providers = new Map(catalog.listProviders().map(provider => [provider.id, provider.definition.client_urls]));
  const result: ModelCandidate[] = [];
  for (const route of routes) {
    if (route.provider.startsWith(SUBSCRIPTION_PREFIX)) {
      const account = subscriptions?.get(route.provider.slice(SUBSCRIPTION_PREFIX.length));
      if (account) result.push({ ...route, subscription: { id: account.id, name: account.name } });
      continue;
    }
    const urls = providers.get(route.provider);
    if (!urls) continue;
    const supported = runtime === 'chat' ? Object.values(urls).some(Boolean)
      : runtime === 'codex' ? urls.responses?.endsWith('/responses')
        : urls.completions?.endsWith('/chat/completions') || urls.anthropic?.endsWith('/messages');
    if (!supported) continue;
    for (const keyId of db.models.keyIds(route.provider)) result.push({ ...route, keyId });
  }
  return result;
}

/** 延迟到实际请求前解密，已删除的密钥不可复用。 */
export function resolveCandidateKey(candidate: ModelCandidate): string {
  const key = candidate.keyId && getSqliteManager().models.readKey(candidate.provider, candidate.keyId);
  if (!key) throw new Error('服务商密钥不可用');
  return key;
}
