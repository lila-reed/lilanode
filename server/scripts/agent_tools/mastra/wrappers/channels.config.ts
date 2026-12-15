import { BaseToolConfig } from './common.js';
import type { ChannelConfig } from '@mastra/core/channels';

/** 消息通道配置，保存通道名称、回复指令和可选的发送适配器。 */
class ChannelsConfig extends BaseToolConfig {
  /** 创建配置实例；可用 `send` 回调将回复发回 Slack 等宿主通道。 */
  constructor(options: Partial<ChannelsConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** 当前消息所属通道名称。 */
  channel!: string;

  /** 生成回复时使用的系统级指令。 */
  instructions!: string;

  /** 宿主发送回调；提供后会在模型生成回复后调用。 */
  send?: (channel: string, text: string) => Promise<void>;

  /**【必填】按平台名称注册的 Chat SDK adapter。 */
  adapters!: ChannelConfig['adapters'];
  /**【可选】覆盖私信、提及、普通消息等内置事件处理器。 */
  handlers?: ChannelConfig['handlers'];
  /**【可选】选择作为文件内容传给模型的 MIME 类型。 */
  inlineMedia?: ChannelConfig['inlineMedia'];
  /**【可选】将消息中的链接内容作为文件传给模型。 */
  inlineLinks?: ChannelConfig['inlineLinks'];
  /**【可选】通道附件可存入 Agent workspace 的最大字节数。 */
  maxAttachmentStorageBytes?: ChannelConfig['maxAttachmentStorageBytes'];
  /**【可选】管理通道状态、去重和订阅的状态适配器。 */
  state?: ChannelConfig['state'];
  /**【可选】平台上的 Bot 显示名称。 */
  userName?: ChannelConfig['userName'];
  /**【可选】首次响应时从平台线程历史中读取消息的配置。 */
  threadContext?: ChannelConfig['threadContext'];
  /**【可选】是否向 Agent 暴露通道反应等工具。 */
  tools?: ChannelConfig['tools'];
  /**【可选】传递给底层 Chat SDK 的额外配置。 */
  chatOptions?: ChannelConfig['chatOptions'];
  /**【可选】新建线程时解析其 Memory resourceId。 */
  resolveResourceId?: ChannelConfig['resolveResourceId'];
  /**【可选】新建线程时解析 Mastra threadId。 */
  resolveThreadId?: ChannelConfig['resolveThreadId'];
  /**【可选】保持 serverless 调用运行直到后台任务完成。 */
  waitUntil?: ChannelConfig['waitUntil'];
  /**【可选】根据请求上下文解析 serverless waitUntil 函数。 */
  resolveWaitUntil?: ChannelConfig['resolveWaitUntil'];
}

export { ChannelsConfig };
