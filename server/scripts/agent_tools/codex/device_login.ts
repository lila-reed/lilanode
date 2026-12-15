import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { CODEX_ACCOUNT_ID, codexAccountEnv, codexHome, isChatGptLoggedIn } from './accounts.js';

/** 登录任务可公开给发起管理员查询的状态。 */
export type DeviceLoginStatus = {
  /** 登录任务当前阶段。 */
  state: 'starting' | 'waiting' | 'success' | 'failed';
  /** 通过严格校验的 OpenAI 设备登录固定地址。 */
  url?: string;
  /** 从 CLI 明确标记的设备验证码。 */
  code?: string;
};

/** 设备登录流程中可替换的本机依赖，供离线测试注入。 */
export interface DeviceLoginDependencies {
  /** 取得账号隔离目录。 */
  getHome(id: string): string;
  /** 取得账号隔离环境变量。 */
  getEnv(id: string): Record<string, string>;
  /** 查询隔离目录是否已完成 ChatGPT 登录。 */
  isLoggedIn(id: string): Promise<boolean>;
  /** 创建账号隔离目录。 */
  makeDirectory(path: string): void;
  /** 启动设备登录进程。 */
  startProcess(executable: string, args: string[], options: { cwd: string; env: Record<string, string>; windowsHide: true }): ChildProcess;
  /** 解析优先使用的 Codex 原生可执行文件或 JS 启动文件。 */
  resolveCommand(): { executable: string; prefixArgs: string[] };
  /** 返回当前时间戳。 */
  now(): number;
  /** 安排到期回调并返回可取消计时器。 */
  scheduleExpiry(callback: () => void, delayMs: number): { cancel(): void };
}

/** 固定设备认证地址，永远不直接回显 CLI 提供的任意 URL。 */
const DEVICE_URL = 'https://auth.openai.com/codex/device';
/** 单任务最长生存时间，过期后自动终止进程并清理记录。 */
const TASK_TTL_MS = 15 * 60 * 1000;
/** 已结束任务保留时间，供发起者读取最终状态。 */
const FINISHED_TTL_MS = 2 * 60 * 1000;
/** Codex CLI 使用的隔离存储配置。 */
const CONFIG_ARGS = ['-c', 'cli_auth_credentials_store="file"', '-c', 'forced_login_method="chatgpt"'];
/** 官方 CLI 设备授权输出的验证码标签格式。 */
const INLINE_CODE_PATTERN = /(?:device\s+)?(?:verification\s+)?code\s*[:：]\s*([A-Z0-9]{4,8}-[A-Z0-9]{4,8})\b/i;
/** 本机 Codex CLI 的提示文案，验证码位于编号提示后一至两行。 */
const DEVICE_CODE_LINE_PATTERN = /Enter this one-time code[^\r\n]*(?:\r?\n){1,2}[ \t]*([A-Z0-9]{4,8}-[A-Z0-9]{4,8})\b/i;
/** ANSI 控制序列清理格式。 */
const ANSI_PATTERN = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\))/g;
const codexRequire = createRequire(import.meta.url);

/** 默认使用已安装 npm 包中的原生 CLI，使 Windows 取消时直接结束原生进程。 */
const DEFAULT_DEPENDENCIES: DeviceLoginDependencies = {
  getHome: codexHome,
  getEnv: codexAccountEnv,
  isLoggedIn: isChatGptLoggedIn,
  makeDirectory: path => mkdirSync(path, { recursive: true, mode: 0o700 }),
  startProcess: (executable, args, options) => spawn(executable, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] }),
  resolveCommand: () => {
    if (process.platform === 'win32') {
      const packageName = process.arch === 'arm64' ? '@openai/codex-win32-arm64' : '@openai/codex-win32-x64';
      const packageJson = codexRequire.resolve(`${packageName}/package.json`);
      const target = process.arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
      const binary = join(packageJson, '..', 'vendor', target, 'bin', 'codex.exe');
      if (existsSync(binary)) return { executable: binary, prefixArgs: [] };
      throw new Error('Native Codex executable is unavailable');
    }
    return { executable: process.execPath, prefixArgs: [codexRequire.resolve('@openai/codex/bin/codex.js')] };
  },
  now: Date.now,
  scheduleExpiry: (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    timer.unref();
    return { cancel: () => clearTimeout(timer) };
  },
};

/** 设备登录任务的内部数据，包含所有者和进程但不暴露给前端。 */
interface DeviceLoginTask {
  /** 随机任务 ID。 */
  id: string;
  /** 仅允许此管理员查询和取消。 */
  adminId: number;
  /** 使用的隔离账号 ID。 */
  accountId: string;
  /** 创建时间戳。 */
  createdAt: number;
  /** 最近更新时间戳。 */
  updatedAt: number;
  /** 对外状态。 */
  status: DeviceLoginStatus;
  /** 登录 CLI 子进程。 */
  child?: ChildProcess;
  /** 最近的输出尾部，仅用于识别设备 URL 和验证码。 */
  outputTail: string;
  /** 进程是否已被主动取消。 */
  cancelled: boolean;
  /** 超时后主动结束任务的计时器。 */
  expiryTimer?: { cancel(): void };
}

/** 启动并管理按管理员和账号隔离的 Codex 设备登录任务。 */
export class DeviceLoginManager {
  /** 正在运行或等待登录的任务。 */
  private readonly tasks = new Map<string, DeviceLoginTask>();
  /** 每个账号至多一个活动任务。 */
  private readonly accountTasks = new Map<string, string>();
  /** 每个管理员至多一个活动登录任务。 */
  private readonly adminTasks = new Map<number, string>();

  /** 创建设备登录任务并立即返回随机任务 ID。 */
  constructor(private readonly dependencies: DeviceLoginDependencies = DEFAULT_DEPENDENCIES) {}

  /** 启动一个管理员发起的账号设备登录任务。 */
  start(adminId: number, accountId: string): string {
    this.cleanupExpired();
    const id = randomUUID();
    const valid = Number.isSafeInteger(adminId) && adminId > 0 && CODEX_ACCOUNT_ID.safeParse(accountId).success;
    const busy = !valid || this.accountTasks.has(accountId) || this.adminTasks.has(adminId);
    const task: DeviceLoginTask = {
      id, adminId, accountId, createdAt: this.dependencies.now(), updatedAt: this.dependencies.now(),
      status: { state: busy ? 'failed' : 'starting' }, outputTail: '', cancelled: false,
    };
    this.tasks.set(id, task);
    if (!busy) {
      this.accountTasks.set(accountId, id);
      this.adminTasks.set(adminId, id);
      task.expiryTimer = this.dependencies.scheduleExpiry(() => this.expire(task), TASK_TTL_MS);
      void this.launch(task);
    }
    return id;
  }

  /** 返回任务状态，仅任务发起管理员可以查询。 */
  status(adminId: number, taskId: string): DeviceLoginStatus | undefined {
    this.cleanupExpired();
    const task = this.tasks.get(taskId);
    if (!task || task.adminId !== adminId) return undefined;
    return task.status.state === 'starting' ? { state: 'starting' } : { ...task.status };
  }

  /** 取消任务，仅任务发起管理员可以取消。 */
  cancel(adminId: number, taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task || task.adminId !== adminId || task.status.state === 'success' || task.status.state === 'failed') return false;
    task.cancelled = true;
    task.status = { state: 'failed' };
    task.updatedAt = this.dependencies.now();
    task.expiryTimer?.cancel();
    task.expiryTimer = undefined;
    this.kill(task);
    this.releaseAccount(task);
    this.releaseAdmin(task);
    return true;
  }

  /** 停止全部任务并清空进程记录，供服务停机钩子调用。 */
  stop(): void {
    for (const task of this.tasks.values()) {
      task.cancelled = true;
      task.expiryTimer?.cancel();
      this.kill(task);
    }
    this.tasks.clear();
    this.accountTasks.clear();
    this.adminTasks.clear();
  }

  /** 载入授权账号、启动隔离 CLI 并监听脱敏输出。 */
  private async launch(task: DeviceLoginTask): Promise<void> {
    try {
      if (!Number.isSafeInteger(task.adminId) || task.adminId <= 0 || !CODEX_ACCOUNT_ID.safeParse(task.accountId).success) throw new Error();
      if (task.cancelled || !this.tasks.has(task.id)) return;
      const home = this.dependencies.getHome(task.accountId);
      this.dependencies.makeDirectory(home);
      const command = this.dependencies.resolveCommand();
      const child = this.dependencies.startProcess(command.executable,
        [...command.prefixArgs, ...CONFIG_ARGS, 'login', '--device-auth'],
        { cwd: home, env: this.dependencies.getEnv(task.accountId), windowsHide: true });
      task.child = child;
      child.stdout?.on('data', (chunk: Buffer | string) => this.consumeOutput(task, chunk));
      child.stderr?.on('data', (chunk: Buffer | string) => this.consumeOutput(task, chunk));
      child.once('error', () => this.finish(task, false));
      child.once('close', code => { void this.onClose(task, code); });
    } catch {
      this.finish(task, false);
    }
  }

  /** 只解析白名单设备 URL 与带明确标签的验证码，不保留或转发原始流。 */
  private consumeOutput(task: DeviceLoginTask, chunk: Buffer | string): void {
    if (task.cancelled || !this.tasks.has(task.id)) return;
    const text = (task.outputTail + String(chunk)).replace(ANSI_PATTERN, '');
    task.outputTail = text.slice(-4096);
    if (text.includes(DEVICE_URL) || /https:\/\/auth\.openai\.com\/codex\/device(?:\b|[/?#])/i.test(text)) task.status.url = DEVICE_URL;
    const match = INLINE_CODE_PATTERN.exec(text) ?? DEVICE_CODE_LINE_PATTERN.exec(text);
    if (match) task.status.code = match[1].toUpperCase();
    if (task.status.url && task.status.code) task.status.state = 'waiting';
    task.updatedAt = this.dependencies.now();
  }

  /** 进程结束后仅通过账号登录状态判定成功，不读取认证文件。 */
  private async onClose(task: DeviceLoginTask, exitCode: number | null): Promise<void> {
    if (task.cancelled || !this.tasks.has(task.id)) return;
    let loggedIn = false;
    try { loggedIn = exitCode === 0 && await this.dependencies.isLoggedIn(task.accountId); } catch { /* 隐去底层错误详情。 */ }
    this.finish(task, loggedIn);
  }

  /** 标记任务结果并释放账号并发槽位。 */
  private finish(task: DeviceLoginTask, success: boolean): void {
    if (task.cancelled || !this.tasks.has(task.id)) return;
    task.status = success ? { state: 'success' } : { state: 'failed' };
    task.updatedAt = this.dependencies.now();
    task.expiryTimer?.cancel();
    task.expiryTimer = undefined;
    task.child = undefined;
    task.outputTail = '';
    this.releaseAccount(task);
    this.releaseAdmin(task);
  }

  /** 结束正在运行的进程，隐藏任何系统错误或输出。 */
  private kill(task: DeviceLoginTask): void {
    try { task.child?.kill(); } catch { /* 取消接口不泄露本机进程错误。 */ }
    task.child = undefined;
    task.outputTail = '';
  }

  /** 释放任务占用的账号并发槽位。 */
  private releaseAccount(task: DeviceLoginTask): void {
    if (this.accountTasks.get(task.accountId) === task.id) this.accountTasks.delete(task.accountId);
  }

  /** 释放任务占用的管理员并发槽位。 */
  private releaseAdmin(task: DeviceLoginTask): void {
    if (this.adminTasks.get(task.adminId) === task.id) this.adminTasks.delete(task.adminId);
  }

  /** 主动结束超过有效期的任务，无需等待状态查询触发清理。 */
  private expire(task: DeviceLoginTask): void {
    if (!this.tasks.has(task.id) || task.status.state === 'success' || task.status.state === 'failed') return;
    task.expiryTimer = undefined;
    task.cancelled = true;
    task.status = { state: 'failed' };
    task.updatedAt = this.dependencies.now();
    this.kill(task);
    this.releaseAccount(task);
    this.releaseAdmin(task);
  }

  /** 清理过期任务，并终止超过有效期的登录进程。 */
  private cleanupExpired(): void {
    const now = this.dependencies.now();
    for (const task of this.tasks.values()) {
      const ttl = task.status.state === 'starting' || task.status.state === 'waiting' ? TASK_TTL_MS : FINISHED_TTL_MS;
      const expiryAnchor = task.status.state === 'starting' || task.status.state === 'waiting' ? task.createdAt : task.updatedAt;
      if (now - expiryAnchor <= ttl) continue;
      task.cancelled = true;
      task.expiryTimer?.cancel();
      this.kill(task);
      this.releaseAccount(task);
      this.releaseAdmin(task);
      this.tasks.delete(task.id);
    }
  }
}
