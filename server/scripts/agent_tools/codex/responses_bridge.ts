import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { pipeline } from 'node:stream/promises';
import type { CodexApiConnection } from './runtime.js';

const LOOPBACK = '127.0.0.1';
const RESPONSE_PATH = '/responses';
const REQUEST_LIMIT = 16 * 1024 * 1024;

/**
 * SDK 一轮内部可自主发出多次模型请求。竞赛只允许每个宿主步骤一次 Responses 请求，
 * 不把真实凭据交给 CLI，也不向模型注册本机工具。监听器只在当前 generate 期间存在。
 */
export async function openResponsesBridge(connection: CodexApiConnection) {
  const key = connection.apiKey?.trim();
  if (!key) throw new Error('未配置 Codex 模型密钥');
  const endpoint = new URL(connection.baseUrl.replace(/\/$/, '') + RESPONSE_PATH);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && endpoint.hostname === LOOPBACK)) {
    throw new Error('Codex 模型端点需要 HTTPS 或本机回环地址');
  }
  const token = randomUUID();
  let permit: AbortSignal | undefined;
  const server = createServer(async (request, response) => {
    if (request.method !== 'POST' || request.url !== RESPONSE_PATH || request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(403).end();
      return;
    }
    const signal = permit;
    if (!signal || signal.aborted) {
      response.writeHead(400).end('No pending model step');
      return;
    }
    permit = undefined;
    const disconnected = new AbortController();
    response.on('close', () => disconnected.abort());
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > REQUEST_LIMIT) {
          response.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      body.model = connection.model;
      body.tools = [];
      body.tool_choice = 'none';
      if (connection.disableThinking) body.reasoning = { effort: 'none' };
      delete body.parallel_tool_calls;
      if (connection.maxOutputTokens) body.max_output_tokens = connection.maxOutputTokens;
      const upstream = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, disconnected.signal]),
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify(body),
      });
      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel();
        response.writeHead(upstream.status).end(`Responses HTTP ${upstream.status}`);
        return;
      }
      response.writeHead(upstream.status, { 'content-type': 'text/event-stream' });
      await pipeline(upstream.body, response);
    } catch {
      if (!response.headersSent) response.writeHead(502).end('Responses request failed');
      else response.destroy();
    }
  });
  await once(server.listen(0, LOOPBACK), 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('无法初始化 Codex 本机连接');
  }
  return {
    /** 仅本次任务有效的本地地址与一次性凭据。 */
    baseUrl: `http://${LOOPBACK}:${address.port}`,
    apiKey: token,
    /** 每次开始一个新的受控步骤时开放一次请求。 */
    allowStep(signal: AbortSignal) { permit = signal; },
    /** 立即撤销授权并终止本机连接。 */
    close() {
      permit = undefined;
      server.close();
      server.closeAllConnections();
    },
  };
}
