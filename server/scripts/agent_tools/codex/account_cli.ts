import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CODEX_ACCOUNT_ID, codexAccountEnv, codexHome, isChatGptLoggedIn, loadCodexAccounts,
  type CodexAccount,
} from './accounts.js';

/** 管理员命令支持的操作。 */
export const CODEX_ACCOUNT_COMMANDS = ['login', 'device-login', 'status', 'logout'] as const;
/** Codex CLI 使用文件保存凭据，避免与默认用户会话共享。 */
const CODEX_CONFIG_ARGS = ['-c', 'cli_auth_credentials_store="file"'] as const;
/** 登录时强制选择 ChatGPT 授权流程。 */
const CODEX_LOGIN_CONFIG_ARGS = ['-c', 'forced_login_method="chatgpt"'] as const;
/** 本命令的用法提示。 */
const CODEX_ACCOUNT_USAGE = '用法: node --import tsx server/scripts/agent_tools/codex/account_cli.ts <login|device-login|status|logout> <id>';

/** 命令依赖可替换，以便离线测试且不触碰真实账户。 */
export interface CodexAccountCliDependencies {
  /** 读取管理员配置的账号列表。 */
  loadAccounts(): Promise<CodexAccount[]>;
  /** 返回账号专属目录。 */
  getHome(id: string): string;
  /** 返回账号隔离后的子进程环境。 */
  getEnv(id: string): Record<string, string>;
  /** 查询 ChatGPT 登录状态。 */
  isLoggedIn(id: string): Promise<boolean>;
  /** 创建账号专属目录。 */
  makeDirectory(path: string): Promise<unknown>;
  /** 启动可交互的 Codex CLI 进程。 */
  run(executable: string, args: string[], options: { cwd: string; env: Record<string, string>; stdio: 'inherit'; windowsHide: false }): number;
  /** 解析本机安装的 Codex CLI 路径。 */
  resolveCli(): string;
}

/** 默认运行依赖，所有认证输入由 Codex CLI 自己交互获取。 */
const DEFAULT_DEPENDENCIES: CodexAccountCliDependencies = {
  loadAccounts: loadCodexAccounts,
  getHome: codexHome,
  getEnv: codexAccountEnv,
  isLoggedIn: isChatGptLoggedIn,
  makeDirectory: path => mkdir(path, { recursive: true, mode: 0o700 }),
  run: (executable, args, options) => {
    const result = spawnSync(executable, args, options);
    return result.status ?? 1;
  },
  resolveCli: () => createRequire(import.meta.url).resolve('@openai/codex/bin/codex.js'),
};

/** 校验命令参数、确认账号已配置，再执行相应的本机 CLI 操作。 */
export async function runCodexAccountCli(
  argv: readonly string[], dependencies: CodexAccountCliDependencies = DEFAULT_DEPENDENCIES,
): Promise<number> {
  if (argv.length !== 2 || !CODEX_ACCOUNT_COMMANDS.includes(argv[0] as typeof CODEX_ACCOUNT_COMMANDS[number]) || !CODEX_ACCOUNT_ID.safeParse(argv[1]).success) {
    process.stderr.write(`${CODEX_ACCOUNT_USAGE}\n`);
    return 2;
  }
  const [command, id] = argv as [typeof CODEX_ACCOUNT_COMMANDS[number], string];
  const account = (await dependencies.loadAccounts()).find((item: CodexAccount) => item.id === id);
  if (!account) {
    process.stderr.write(`未配置 Codex 账号: ${id}\n`);
    return 2;
  }
  if (command === 'status') {
    const loggedIn = await dependencies.isLoggedIn(id);
    process.stdout.write(`${id}: ${loggedIn ? '已登录' : '未登录'}\n`);
    return loggedIn ? 0 : 1;
  }
  const home = dependencies.getHome(id);
  await dependencies.makeDirectory(home);
  const cliArgs: string[] = [...CODEX_CONFIG_ARGS];
  if (command === 'login' || command === 'device-login') cliArgs.push(...CODEX_LOGIN_CONFIG_ARGS);
  cliArgs.push(command === 'device-login' ? 'login' : command);
  if (command === 'device-login') cliArgs.push('--device-auth');
  return dependencies.run(process.execPath, [dependencies.resolveCli(), ...cliArgs], {
    cwd: home, env: dependencies.getEnv(id), stdio: 'inherit', windowsHide: false,
  });
}

/** 仅在作为脚本直接启动时执行命令。 */
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCodexAccountCli(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
    process.stderr.write(`Codex 账号命令失败: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
