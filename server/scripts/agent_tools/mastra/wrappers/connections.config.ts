import type { MCPClientOptions } from '@mastra/mcp';

/** 外部服务连接配置，可设置 HTTP 请求参数或 Mastra MCP server 定义。 */
class ConnectionsConfig {
  /** 创建连接配置；MCP 场景通过 `servers` 描述可用服务器。 */
  constructor(options: Partial<ConnectionsConfig> = {}) {
    Object.assign(this, options);
  }

  /**【必填】外部 HTTP 服务的根地址。 */
  baseUrl!: string;

  /**【必填】MCP 客户端在 Mastra 中使用的唯一 ID。 */
  id!: string;

  /**【可选】直接传给外部 HTTP 服务的 Bearer token。 */
  apiKey?: string;

  /**【可选】发往 HTTP 服务的附加请求头。 */
  headers?: Record<string, string>;

  /**【必填】传给 Mastra MCPClient 的 server 定义；没有 MCP server 时可为空对象。 */
  servers!: MCPClientOptions['servers'];

  /**【可选】MCP server 请求超时时间，单位毫秒。 */
  timeout?: MCPClientOptions['timeout'];
  /**【可选】MCP typegen 生成文件的相对输出路径。 */
  typegen?: MCPClientOptions['typegen'];
  /**【可选】连接时发送给 MCP server 的默认客户端名称和版本。 */
  clientInfo?: MCPClientOptions['clientInfo'];
  /**【可选】是否自动注册进程退出钩子以关闭 MCP 连接。 */
  registerProcessHooks?: MCPClientOptions['registerProcessHooks'];
  /**【可选】MCP Events 的 Webhook 地址及签名配置。 */
  webhook?: MCPClientOptions['webhook'];
}

export { ConnectionsConfig };
