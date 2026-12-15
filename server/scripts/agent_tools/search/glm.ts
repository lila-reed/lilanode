import { randomUUID } from 'node:crypto';
import { readGlmSearchKey, searchSettings } from './settings.js';

/** 智谱网络搜索单条结果。 */
export interface GlmSearchResult {
  /** 页面标题。 */
  title: string;
  /** 页面 URL。 */
  url: string;
  /** 搜索摘要。 */
  content: string;
}

const GLM_SEARCH_URL = 'https://open.bigmodel.cn/api/paas/v4/web_search';
const MAX_QUERY_LENGTH = 70;
const REQUEST_TIMEOUT_MS = 15_000;

/** 使用已保存的密钥调用智谱 Web Search API。 */
export async function glmSearch(query: string, signal: AbortSignal, options = searchSettings()): Promise<GlmSearchResult[]> {
  const apiKey = readGlmSearchKey(options.entryId);
  if (!apiKey) throw new Error('GLM 网络搜索尚未配置 API Key');
  const normalizedQuery = query.trim();
  if (!normalizedQuery || normalizedQuery.length > MAX_QUERY_LENGTH) throw new TypeError('搜索内容必须为 1 到 70 个字符');

  const response = await fetch(GLM_SEARCH_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      search_query: normalizedQuery,
      search_engine: options.engine,
      search_intent: options.intent,
      ...(options.recency !== 'noLimit' && {search_recency_filter:options.recency}),
      ...(options.engine !== 'search_pro_quark' && {
        ...(options.domain && {search_domain_filter:options.domain}),
        ...(!(options.domain && options.recency!=='noLimit') && {count:options.count}),
      }),
      request_id: randomUUID(),
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`GLM 网络搜索请求失败（HTTP ${response.status}）`);
  const payload = await response.json() as { search_result?: Array<{ title?: unknown; link?: unknown; content?: unknown }> };
  if (!Array.isArray(payload.search_result)) return [];
  return payload.search_result.flatMap(item => {
    const title = typeof item.title === 'string' ? item.title : '';
    const url = typeof item.link === 'string' ? item.link : '';
    const content = typeof item.content === 'string' ? item.content : '';
    return title || url || content ? [{ title, url, content }] : [];
  });
}
