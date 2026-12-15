import type { Dirent } from 'node:fs';
import { lstat, open, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const ROLLOUT_PREFIX = 'rollout-';
const MAX_TAIL_BYTES = 256 * 1024;
const MAX_DAYS_WITH_START = 31;
const MAX_DAYS_WITHOUT_START = 7;
const THREAD_ID = /^[a-z0-9_-]{1,128}$/i;

/** 只读当前 Codex rollout 尾部的最后一次 token_count 样本。 */
export async function readCodexContext(
  home: string,
  threadId: string,
  started?: number,
): Promise<number | undefined> {
  if (!home || !THREAD_ID.test(threadId) || (started !== undefined && (!Number.isFinite(started) || started <= 0)))
    return undefined;
  if (started !== undefined && !Number.isFinite(new Date(started).getTime())) return undefined;
  const now = new Date();
  const latestDay = localDay(now);
  const requestedDay = started === undefined ? addDays(latestDay, -MAX_DAYS_WITHOUT_START) : localDay(new Date(started));
  const earliestDay = requestedDay < addDays(latestDay, -MAX_DAYS_WITH_START)
    ? addDays(latestDay, -MAX_DAYS_WITH_START)
    : requestedDay;
  const sessions = resolve(home, 'sessions');
  const minimumTime = started;
  let checkedFiles = 0;

  for (let day = latestDay; day >= earliestDay; day = addDays(day, -1)) {
    const directory = join(sessions, day.slice(0, 4), day.slice(4, 6), day.slice(6, 8));
    let names: string[];
    try { names = await readdir(directory); }
    catch (error) {
      if (isMissing(error)) continue;
      return undefined;
    }
    const matches = names.filter(name => name.startsWith(ROLLOUT_PREFIX) && name.endsWith(`-${threadId}.jsonl`));
    if (!matches.length) continue;

    const candidates: Array<{path:string;mtime:number}> = [];
    for (const name of matches.slice(0, 4)) {
      const path = join(directory, name);
      try {
        const info = await lstat(path);
        if (info.isFile() && !info.isSymbolicLink()) candidates.push({ path, mtime: info.mtimeMs });
      } catch { /* 消失或不可读的候选文件不阻止检查其他匹配文件。 */ }
    }
    candidates.sort((a, b) => b.mtime - a.mtime);
    for (const candidate of candidates) {
      if (checkedFiles >= 4) return undefined;
      checkedFiles++;
      const sample = await readLatestSample(candidate.path, minimumTime);
      if (sample.found) return sample.tokens;
    }
  }
  return undefined;
}

/** 在整个 sessions 历史目录中按精确线程 ID 查找，不能因会话较旧而误判丢失。 */
export async function hasCodexThread(home: string, threadId: string): Promise<boolean> {
  return (await findCodexThreadRollouts(home, threadId)).length > 0;
}

/** 查找线程在所有会话日期目录中的日志，按最近更新时间优先。 */
export async function findCodexThreadRollouts(home: string, threadId: string): Promise<string[]> {
  if (!home || !THREAD_ID.test(threadId)) return [];
  const sessions = resolve(home, 'sessions');
  const candidates: Array<{ path: string; mtime: number }> = [];
  let years: Dirent[];
  try { years = await readdir(sessions, { withFileTypes: true }); }
  catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  for (const year of years) {
    if (!year.isDirectory() || !/^\d{4}$/.test(year.name)) continue;
    let months: Dirent[];
    try { months = await readdir(join(sessions, year.name), { withFileTypes: true }); }
    catch (error) { if (isMissing(error)) continue; throw error; }
    for (const month of months) {
      if (!month.isDirectory() || !/^\d{2}$/.test(month.name)) continue;
      const yearMonth = join(sessions, year.name, month.name);
      let days: Dirent[];
      try { days = await readdir(yearMonth, { withFileTypes: true }); }
      catch (error) { if (isMissing(error)) continue; throw error; }
      for (const day of days) {
        if (!day.isDirectory() || !/^\d{2}$/.test(day.name)) continue;
        const directory = join(yearMonth, day.name);
        let names: string[];
        try { names = await readdir(directory); }
        catch (error) { if (isMissing(error)) continue; throw error; }
        for (const name of names) {
          if (!name.startsWith(ROLLOUT_PREFIX) || !name.endsWith(`-${threadId}.jsonl`)) continue;
          try {
            const path = join(directory, name);
            const info = await lstat(path);
            if (info.isFile() && !info.isSymbolicLink()) candidates.push({ path, mtime: info.mtimeMs });
          } catch (error) { if (!isMissing(error)) throw error; }
        }
      }
    }
  }
  return candidates.sort((a, b) => b.mtime - a.mtime).map(candidate => candidate.path);
}

/** 按精确 thread ID 读取历史目录里的本轮 token 样本，不受日期窗口限制。 */
export async function readCodexThreadContext(
  home: string,
  threadId: string,
  started?: number,
): Promise<number | undefined> {
  if (started !== undefined && (!Number.isFinite(started) || started <= 0 || !Number.isFinite(new Date(started).getTime())))
    return undefined;
  return readThreadSamples(await findCodexThreadRollouts(home, threadId), started);
}

/** 同一生成过程复用已验证的线程文件，避免每一步重扫整个订阅目录。 */
export async function readThreadSamples(paths:readonly string[],started?:number):Promise<number|undefined>{
  for (const path of paths) {
    const sample = await readLatestSample(path, started);
    if (sample.found) return sample.tokens;
  }
  return undefined;
}

async function readLatestSample(path: string, minimumTime?: number): Promise<{found:boolean;tokens?:number}> {
  let file;
  try { file = await open(path, 'r'); }
  catch { return { found: false }; }
  try {
    const info = await file.stat();
    const length = Math.min(info.size, MAX_TAIL_BYTES);
    if (!length) return { found: false };
    const offset = info.size - length;
    const bytes = Buffer.alloc(length);
    const { bytesRead } = await file.read(bytes, 0, length, offset);
    const lines = bytes.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
    if (offset > 0) lines.shift();
    for (let index = lines.length - 1; index >= 0; index--) {
      const row = parseLine(lines[index]);
      if (!row || (minimumTime !== undefined && row.timestamp !== undefined && row.timestamp < minimumTime)) continue;
      if (isCompaction(row.type)) return { found: true };
      if (row.type !== 'token_count') continue;
      const usage = row.payload?.info?.last_token_usage;
      const total = usage?.total_tokens;
      return typeof total === 'number' && Number.isSafeInteger(total) && total >= 0
        ? { found: true, tokens: total }
        : { found: true };
    }
    return { found: false };
  } finally {
    await file.close();
  }
}

interface RolloutRow {
  type: string;
  timestamp?: number;
  payload?: {
    type?: string;
    info?: { last_token_usage?: { total_tokens?: unknown } };
  };
}

function parseLine(line: string): RolloutRow | undefined {
  if (!line) return;
  try {
    const value: unknown = JSON.parse(line);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    const row = value as Record<string, unknown>;
    let timestamp: number | undefined;
    if (typeof row.timestamp === 'string') {
      const parsed = Date.parse(row.timestamp);
      if (Number.isFinite(parsed)) timestamp = parsed;
    }
    const payload = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? row.payload as RolloutRow['payload'] : undefined;
    const type = row.type === 'event_msg' && typeof payload?.type === 'string'
      ? payload.type
      : typeof row.type === 'string' ? row.type : '';
    return type ? { type, timestamp, payload } : undefined;
  } catch {
    return undefined;
  }
}

function isCompaction(type: string) {
  return /(?:^|[_-])(?:compaction|compacted|compact|context_compact)(?:$|[_-])/i.test(type) ||
    /^(?:compaction|compacted|compact)$/i.test(type);
}

function localDay(date: Date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(day: string, count: number) {
  const date = new Date(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)));
  date.setDate(date.getDate() + count);
  return localDay(date);
}

function isMissing(error: unknown) {
  return !!error && typeof error === 'object' && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

/** Codex 0.172 ModelInfo.auto_compact_token_limit 以当前窗口的九成为有效上限。 */
export async function codexContextLimits(home:string):Promise<Map<string,number>> {
  const limits=new Map<string,number>();
  try {
    const {models}=JSON.parse(await readFile(join(home,'models_cache.json'),'utf8'));
    if(Array.isArray(models))for(const model of models){
      const window=model?.context_window??model?.max_context_window;
      if(typeof model?.slug==='string' && Number.isSafeInteger(window) && window>1)
        limits.set(model.slug,Math.floor(window*9/10));
    }
  } catch { /* 未拉取模型目录时不假设默认窗口或订阅型号。 */ }
  return limits;
}
