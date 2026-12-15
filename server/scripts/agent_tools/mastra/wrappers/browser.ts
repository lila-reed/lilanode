import type { BrowserConfig, BrowserPage } from './browser.config.js';
import type { MastraBrowser } from '@mastra/core/browser';

/** 通过配置的浏览器适配器打开 URL，并在调用前校验协议和主机白名单。 */
async function browse(config: BrowserConfig, url: string): Promise<BrowserPage> {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Browser URL must use HTTP or HTTPS');
  if (!config.runtime) throw new Error('Configure a Mastra browser runtime adapter before browsing');
  if (!config.allowedHosts?.length) throw new Error('At least one allowed browser host is required');
  if (!config.allowedHosts.includes(parsed.hostname)) {
    throw new Error(`Host is not allowed: ${parsed.hostname}`);
  }
  return config.runtime.open(parsed.toString());
}
/**
 * 用具体 Browser provider 构造浏览器实例。`MastraBrowser` 是抽象类，需传入
 * `AgentBrowser` 或 `StagehandBrowser` 等子类，而不能直接实例化基类。
 * 示例：`createMastraBrowser(AgentBrowser, { headless: true })`。
 */
function createMastraBrowser<TBrowser extends MastraBrowser, TArgs extends unknown[]>(
  BrowserProvider: new (...args: TArgs) => TBrowser,
  ...args: TArgs
): TBrowser {
  return new BrowserProvider(...args);
}

export { browse, createMastraBrowser };
