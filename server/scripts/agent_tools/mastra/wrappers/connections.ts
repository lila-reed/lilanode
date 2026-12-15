import type { ConnectionsConfig } from './connections.config.js';

/** 向显式配置的外部服务发起 HTTP 请求，并附加可选 Bearer token。 */
async function requestConnection(config: Pick<ConnectionsConfig, 'baseUrl' | 'apiKey' | 'headers'>, path: string, init: RequestInit = {}): Promise<Response> {
  if (!config.baseUrl) throw new Error('Connection baseUrl is required');
  const headers = new Headers({ ...config.headers, ...(init.headers as Record<string, string> | undefined) });
  if (config.apiKey) headers.set('Authorization', `Bearer ${config.apiKey}`);
  return fetch(new URL(path, config.baseUrl), { ...init, headers });
}

/** 创建 Mastra MCP 客户端，用于连接远端工具和资源。 */
async function createMastraMcpConnection(config: ConnectionsConfig, options: Record<string, unknown> = {}) {
  const { MCPClient } = await import('@mastra/mcp');
  if (!config.id) throw new Error('MCP client id is required');
  if (!config.servers || Object.keys(config.servers).length === 0) throw new Error('At least one MCP server is required');
  return new MCPClient({ ...options, ...config });
}

export { createMastraMcpConnection, requestConnection };
