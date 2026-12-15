/** 浏览器打开后解析到的页面内容。 */
interface BrowserPage {
  /** 页面标题；页面未提供标题时为空。 */
  title?: string;

  /** 页面可读文本；未提取到正文时为空。 */
  text?: string;

  /** 导航完成后的 URL，可能与请求地址不同。 */
  url?: string;
}

/** 浏览器适配器接口；由具体 Mastra Browser provider 或宿主服务实现。 */
interface BrowserRuntime {
  /** 打开网页并返回页面标题、正文文本及最终 URL。 */
  open(url: string): Promise<BrowserPage>;
}

/** Browser 包装器配置，可限制允许访问的主机名。 */
class BrowserConfig {
  /** 创建配置实例；例如 `new BrowserConfig({ allowedHosts: ['example.com'] })`。 */
  constructor(options: Partial<BrowserConfig> = {}) {
    Object.assign(this, options);
  }

  /** 执行网页打开操作的具体 provider 或宿主适配器。 */
  runtime?: BrowserRuntime;

  /** 非空时只允许访问列表中的 hostname。 */
  allowedHosts!: string[];
}

export { BrowserConfig };
export type { BrowserPage, BrowserRuntime };
