import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { CodexOptions, ThreadOptions } from '@openai/codex-sdk';
import type { CodexThreadOptions } from './client.js';

const COMPACT_TIMEOUT_MS = 120_000;
const EXIT_TIMEOUT_MS = 1_000;
const APP_SERVER_ARGS = ['app-server', '--listen', 'stdio://'];
const require = createRequire(import.meta.url);

type JsonRecord = Record<string, unknown>;

/** Resolve the same optional native CLI package that the SDK uses, avoiding a Windows node shim process. */
function nativeCodexPath(): string {
  const targets: Record<string, { packageName: string; triple: string; binary: string }> = {
    'win32-x64': { packageName: '@openai/codex-win32-x64', triple: 'x86_64-pc-windows-msvc', binary: 'codex.exe' },
    'win32-arm64': { packageName: '@openai/codex-win32-arm64', triple: 'aarch64-pc-windows-msvc', binary: 'codex.exe' },
    'linux-x64': { packageName: '@openai/codex-linux-x64', triple: 'x86_64-unknown-linux-musl', binary: 'codex' },
    'linux-arm64': { packageName: '@openai/codex-linux-arm64', triple: 'aarch64-unknown-linux-musl', binary: 'codex' },
    'darwin-x64': { packageName: '@openai/codex-darwin-x64', triple: 'x86_64-apple-darwin', binary: 'codex' },
    'darwin-arm64': { packageName: '@openai/codex-darwin-arm64', triple: 'aarch64-apple-darwin', binary: 'codex' },
  };
  const target = targets[`${process.platform}-${process.arch}`];
  if (!target) throw new Error(`Codex app-server is unsupported on ${process.platform}/${process.arch}`);
  const packagePath = require.resolve(`${target.packageName}/package.json`);
  const binaryPath = join(dirname(packagePath), 'vendor', target.triple, 'bin', target.binary);
  if (!existsSync(binaryPath)) throw new Error(`Codex native CLI binary is missing: ${binaryPath}`);
  return binaryPath;
}

/** Convert the SDK's structured config into the same TOML overrides it passes to Codex CLI. */
function configOverrides(config: CodexOptions['config']): string[] {
  const result: string[] = [];
  const visit = (value: unknown, prefix: string) => {
    if (isPlainObject(value)) {
      const entries = Object.entries(value);
      if (!entries.length && prefix) result.push(`${prefix}={}`);
      for (const [key, child] of entries) {
        if (!key) throw new Error('Codex config override keys must be non-empty strings');
        if (child === undefined) continue;
        visit(child, prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    if (!prefix) throw new Error('Codex config overrides must be a plain object');
    result.push(`${prefix}=${tomlValue(value, prefix)}`);
  };
  if (config !== undefined) visit(config, '');
  return result;
}

function tomlValue(value: unknown, path: string): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return `[${value.map((item, index) => tomlValue(item, `${path}[${index}]`)).join(', ')}]`;
  if (isPlainObject(value)) {
    return `{${Object.entries(value).filter(([, child]) => child !== undefined)
      .map(([key, child]) => `${tomlKey(key)} = ${tomlValue(child, `${path}.${key}`)}`).join(', ')}}`;
  }
  if (value === null) throw new Error(`Codex config override at ${path} cannot be null`);
  throw new Error(`Unsupported Codex config override value at ${path}: ${typeof value}`);
}

function tomlKey(key: string): string {
  if (!key) throw new Error('Codex config override keys must be non-empty strings');
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function commandFor(options: CodexThreadOptions): { executable: string; args: string[]; env: NodeJS.ProcessEnv } {
  const client = options.client ?? {};
  const cliPath = client.codexPathOverride ?? nativeCodexPath();
  const args: string[] = [];
  for (const override of configOverrides(client.config)) args.push('-c', override);
  for (const override of client.configOverrides ?? []) args.push('-c', override);
  if (client.baseUrl) args.push('-c', `openai_base_url=${JSON.stringify(client.baseUrl)}`);
  args.push(...APP_SERVER_ARGS);

  // As in the SDK, a supplied env replaces inheritance; apiKey is then injected as CODEX_API_KEY.
  const env: NodeJS.ProcessEnv = client.env ? { ...client.env } : { ...process.env };
  if (client.apiKey !== undefined) env.CODEX_API_KEY = client.apiKey;
  // Native Codex binary launches directly; a JS override remains useful for offline protocol tests.
  return cliPath.toLowerCase().endsWith('.js')
    ? { executable: process.execPath, args: [cliPath, ...args], env }
    : { executable: cliPath, args, env };
}

/** Resume a persisted Codex thread and request its native app-server context compaction. */
export async function compactCodexThread(
  options: CodexThreadOptions,
  threadId: string,
  signal: AbortSignal,
): Promise<void> {
  const id = threadId.trim();
  if (!id || id.startsWith('-')) throw new Error('Codex threadId cannot be empty or a CLI option');
  signal.throwIfAborted();

  const command = commandFor(options);
  // Explicitly bypass any user tool bridges during this maintenance-only operation.
  const child = spawn(command.executable, command.args, {
    cwd: options.thread?.workingDirectory,
    env: command.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  await runProtocol(child, id, options.thread, signal);
}

async function runProtocol(
  child: ChildProcessWithoutNullStreams,
  threadId: string,
  thread: ThreadOptions | undefined,
  signal: AbortSignal,
): Promise<void> {
  let stderr = '';
  let nextId = 1;
  let compactStarted = false;
  let sawCompactionItem = false;
  let compactTurnId: string | undefined;
  let completedTurnId: string | undefined;
  let finishCompact: (() => void) | undefined;
  let failCompact: ((error: Error) => void) | undefined;
  const compactDone = new Promise<void>((resolve, reject) => {
    finishCompact = resolve;
    failCompact = reject;
  });
  // Prevent a fast terminal notification racing ahead of the request acknowledgment from becoming unhandled.
  void compactDone.catch(() => undefined);
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const lines = createInterface({ input: child.stdout });

  const request = (method: string, params: unknown): Promise<unknown> => {
    if (!child.stdin.writable) return Promise.reject(new Error('Codex app-server stdin is closed'));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', error => {
        if (error) {
          pending.delete(id);
          reject(error);
        }
      });
    });
  };

  const onLine = (line: string) => {
    if (!line.trim()) return;
    let message: JsonRecord;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!isPlainObject(parsed)) throw new Error('not a JSON object');
      message = parsed;
    } catch (error) {
      for (const call of pending.values()) call.reject(new Error('Invalid Codex app-server response', { cause: error }));
      pending.clear();
      return;
    }

    if (compactStarted && isPlainObject(message.params) && message.params.threadId === threadId) {
      if (message.method === 'item/completed' && isPlainObject(message.params.item)
        && message.params.item.type === 'contextCompaction' && typeof message.params.turnId === 'string') {
        sawCompactionItem = true;
        compactTurnId = message.params.turnId;
      } else if (message.method === 'turn/completed' && isPlainObject(message.params.turn)
        && typeof message.params.turn.id === 'string') {
        const turn = message.params.turn;
        completedTurnId = message.params.turn.id;
        if (turn.status === 'failed' || turn.status === 'interrupted') {
          const reason = isPlainObject(turn.error) && typeof turn.error.message === 'string'
            ? turn.error.message
            : `Codex compaction turn ${turn.status}`;
          failCompact?.(new Error(reason));
        } else if (turn.status === 'completed' && (!sawCompactionItem || compactTurnId !== turn.id)) {
          failCompact?.(new Error('Codex compaction turn completed without a contextCompaction item'));
        }
      }
      if (sawCompactionItem && compactTurnId === completedTurnId) finishCompact?.();
    }
    if (typeof message.id !== 'number') return;

    const call = pending.get(message.id);
    if (call) {
      pending.delete(message.id);
      if (isPlainObject(message.error)) call.reject(new Error(String(message.error.message ?? 'Codex app-server request failed')));
      else call.resolve(message.result);
      return;
    }
    // The compact workflow needs no server-initiated tools or approvals; reject any such request.
    if (typeof message.method === 'string') {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not available' } }) + '\n');
    }
  };
  lines.on('line', onLine);
  child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-4000); });
  const processExit = new Promise<never>((_, reject) => {
    child.once('error', reject);
    child.once('exit', (code, exitSignal) => reject(new Error(
      `Codex app-server exited before compaction completed (${code ?? exitSignal ?? 'unknown'})${stderr.trim() ? `: ${stderr.trim()}` : ''}`,
    )));
  });

  let timeout: NodeJS.Timeout | undefined;
  let abortHandler: (() => void) | undefined;
  const timeoutError = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error(`Codex thread compaction timed out after ${COMPACT_TIMEOUT_MS} ms`)), COMPACT_TIMEOUT_MS);
    timeout.unref?.();
  });
  const abortError = new Promise<never>((_, reject) => {
    const abort = () => reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    abortHandler = abort;
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });

  try {
    const initialize = request('initialize', {
      clientInfo: { name: 'aiparadise_codex_compactor', title: 'AI Paradise Codex compactor', version: '1.0.0' },
      capabilities: null,
    });
    await Promise.race([initialize, processExit, timeoutError, abortError]);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n');

    const resumeParams = {
      threadId,
      ...(thread?.model && { model: thread.model }),
      ...(thread?.workingDirectory && { cwd: thread.workingDirectory }),
      approvalPolicy: thread?.approvalPolicy ?? 'never',
      sandbox: thread?.sandboxMode ?? 'read-only',
      excludeTurns: true,
    };
    const resumed = await Promise.race([request('thread/resume', resumeParams), processExit, timeoutError, abortError]);
    if (!isPlainObject(resumed) || !isPlainObject(resumed.thread) || resumed.thread.id !== threadId) {
      throw new Error('Codex app-server resumed a different thread');
    }

    compactStarted = true;
    await Promise.race([
      request('thread/compact/start', { threadId }),
      processExit,
      timeoutError,
      abortError,
    ]);
    await Promise.race([compactDone, processExit, timeoutError, abortError]);
  } finally {
    if (timeout) clearTimeout(timeout);
    if (abortHandler) signal.removeEventListener('abort', abortHandler);
    lines.close();
    for (const call of pending.values()) call.reject(new Error('Codex app-server closed'));
    pending.clear();
    if (!child.killed && child.exitCode === null) {
      child.kill();
      await Promise.race([
        new Promise<void>(resolve => child.once('exit', () => resolve())),
        new Promise<void>(resolve => {
          const exitTimer = setTimeout(resolve, EXIT_TIMEOUT_MS);
          exitTimer.unref?.();
        }),
      ]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }
}
