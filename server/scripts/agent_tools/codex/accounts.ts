import { DATA_ROOT } from '../../utility/data_paths.js';
import { CODEX_ACCOUNT_ID, CODEX_ACCOUNTS, type CodexAccount } from '../../model_access/codex_account_schema.js';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { CodexClientOptions } from './client.js';

const CONFIG = new URL('../../../config/agents/codex_accounts.json', import.meta.url);
const ROOT = join(DATA_ROOT, 'codex_accounts');
const STATUS_TIMEOUT_MS = 5000;
const STATUS_CHATGPT = 'Logged in using ChatGPT';
const execFileAsync = promisify(execFile);

export { CODEX_ACCOUNT_ID, CODEX_ACCOUNTS, type CodexAccount };

/** 每次读取以便配置变更及时生效。 */
export async function loadCodexAccounts(): Promise<CodexAccount[]> {
  return CODEX_ACCOUNTS.parse(JSON.parse(await readFile(CONFIG, 'utf8')));
}

/** 专用目录不与管理员的日常 Codex 会话共享。 */
export function codexHome(id: string): string {
  return join(ROOT, `profile-${CODEX_ACCOUNT_ID.parse(id)}`);
}

/** CLI 和 SDK 共用的最小环境，不继承任何宿主的认证或服务商配置。 */
export function codexAccountEnv(id: string): Record<string, string> {
  const home = codexHome(id);
  const env: Record<string, string> = { CODEX_HOME: home, HOME: home, USERPROFILE: home };
  for (const key of ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LANG']) {
    if (process.env[key]) env[key] = process.env[key]!;
  }
  return env;
}

/** 只认可本机 CLI 明确报告的 ChatGPT 登录。状态检查不读取令牌，也不回传原始输出。 */
export async function isChatGptLoggedIn(id: string): Promise<boolean> {
  const home = codexHome(id);
  if (!existsSync(home) || existsSync(join(home, 'config.toml'))) return false;
  try {
    const cli = createRequire(import.meta.url).resolve('@openai/codex/bin/codex.js');
    const { stdout, stderr } = await execFileAsync(process.execPath, [
      cli, '-c', 'cli_auth_credentials_store="file"', 'login', 'status',
    ], { cwd: home, env: codexAccountEnv(id), windowsHide: true, timeout: STATUS_TIMEOUT_MS });
    return [stdout, stderr].some(output => output.split(/\r?\n/).some(line => line.trim() === STATUS_CHATGPT));
  } catch {
    return false;
  }
}

/** 只清退后台设备登录生成的专属目录，保留手工配置的 CLI 会话。 */
export async function logoutWebSubscription(id: string): Promise<boolean> {
  if (!z.uuidv4().safeParse(id).success) return false;
  const home = codexHome(id);
  if (!existsSync(join(home, 'auth.json'))) return true;
  if (existsSync(join(home, 'config.toml'))) return false;
  try {
    const cli = createRequire(import.meta.url).resolve('@openai/codex/bin/codex.js');
    await execFileAsync(process.execPath, [
      cli, '-c', 'cli_auth_credentials_store="file"', 'logout',
    ], { cwd: home, env: codexAccountEnv(id), windowsHide: true, timeout: STATUS_TIMEOUT_MS });
    return !existsSync(join(home, 'auth.json'));
  } catch {
    return false;
  }
}

/** 组装订阅专用 SDK 配置。禁用环境凭据并固定原生服务商，CLI 自行刷新 ChatGPT 登录。 */
export function subscriptionClient(id: string) {
  return {
    env: codexAccountEnv(id),
    config: {
      forced_login_method: 'chatgpt', cli_auth_credentials_store: 'file',
      // 沿用 CLI 的官方认证与默认地址，直接走 HTTP 流，避免比赛每一步都等待 WebSocket 重连。
      model_provider: 'subscription',
      model_providers: {
        subscription: {
          name: 'OpenAI', requires_openai_auth: true, supports_websockets: false, stream_max_retries: 1,
        },
      },
    },
  } satisfies CodexClientOptions;
}

/** 先校验发起人权限，再查询状态。避免对未授权目录执行 CLI。 */
export async function listCodexChoices(accounts: CodexAccount[], owner: number, selected?: ReadonlySet<string>,
  checkLogin = isChatGptLoggedIn) {
  const authorized = accounts.filter(account =>
    account.allowedUserIds.includes(owner) && (!selected || selected.has(account.id)));
  return Promise.all(authorized.map(async ({ id, name, model }) =>
    ({ id, name, model, loggedIn: await checkLogin(id) })));
}

/** 仅公开获授权账户的安全字段。提交时只需检查本场选择的账户。 */
export async function getCodexChoices(owner: number, selected?: ReadonlySet<string>) {
  return listCodexChoices(await loadCodexAccounts(), owner, selected);
}
