import { getSqliteManager } from '../../sqlite/sqlite_manager.js';
import { createCodexRuntime } from '../codex/runtime.js';
import { glmSearch } from './glm.js';
import { searchSettings } from './settings.js';

export const SEARCH_PROBES = 'internal:search-probes';
const TIMEOUT_MS = 60000;
const QUERY = 'Oxygen Not Included wiki';

/** 最近一次已保存搜索服务的测试结果。 */
interface SearchProbe {
  /** 独立搜索条目，旧记录仅按服务区分。 */
  entryId?: string;
  /** 服务。 */
  provider:'codex'|'glm';
  /** 测试完成时间。 */
  at:number;
  /** 是否有实际搜索证据。 */
  ok:boolean;
  /** 仅保留公开配置和脱敏状态。 */
  message:string;
}

/** 读取每条搜索配置最近一次结果。 */
export function searchProbes():SearchProbe[] {
  const models=getSqliteManager().models;
  const id=models.keyIds(SEARCH_PROBES).at(-1);
  return id===undefined ? [] : JSON.parse(models.readKey(SEARCH_PROBES,id)??'[]');
}

/** 仅测试已保存的设置，不更改服务选择。订阅账户由管理接口复核。 */
export async function probeSearch(adminId:number, provider:SearchProbe['provider'], subscription?:{accountId:string;model:string}, settings=searchSettings()) {
  const signal=AbortSignal.timeout(TIMEOUT_MS);
  const label=provider==='glm'?settings.engine:
    [subscription?.accountId,subscription?.model,settings.cached?'缓存':'实时',settings.codexContextSize].join(' · ');
  let ok=false;
  let status='连接失败，请检查配置与服务状态';
  try {
    if(provider==='glm'){
      const rows=await glmSearch(QUERY,signal,{...settings,count:settings.entryId ? settings.count : settings.engine==='search_pro_sogou'?10:1});
      ok=true;
      status=rows.length?'已取得搜索结果':'已连接，本次没有匹配结果';
    } else if(subscription) {
      const runtime=createCodexRuntime({...subscription,model:subscription.model==='default'?undefined:subscription.model,turnTimeoutMs:TIMEOUT_MS});
      const answer=await runtime.webSearch!(QUERY,signal,settings.cached,settings.entryId ? settings.codexCount : 1,settings.codexContextSize);
      ok=answer.searched;
      status=ok?'已完成搜索':'未收到搜索事件';
    }
  } catch(error) {
    const http=error instanceof Error && error.message.match(/HTTP \d{3}/)?.[0];
    if (http) status='请求失败 · '+http;
    if (signal.aborted) status='测试超时';
  }
  const result={provider,entryId:settings.entryId,ok,at:Date.now(),message:label+' · '+status};
  const models=getSqliteManager().models;
  const ids=models.keyIds(SEARCH_PROBES);
  const latest=searchProbes().filter(item=>item.provider!==provider || item.entryId!==settings.entryId);
  models.addKey(SEARCH_PROBES,JSON.stringify([...latest,result]),adminId);
  for(const id of ids) models.deleteKey(id);
  return result;
}
