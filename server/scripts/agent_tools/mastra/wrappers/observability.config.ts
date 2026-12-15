import { BaseToolConfig } from './common.js';

/** 可观测性配置，定义调用指令及每次调用完成后的 trace 回调。 */
class ObservabilityConfig extends BaseToolConfig {
  /** 创建配置实例；`onTrace` 可将耗时和成功状态交给日志系统。 */
  constructor(options: Partial<ObservabilityConfig> = {}) {
    super();
    Object.assign(this, options);
  }

  /** 被跟踪模型调用使用的系统指令。 */
  instructions!: string;

  /** 调用结束时接收名称、耗时和成功状态的回调。 */
  onTrace?: (event: { name: string; durationMs: number; ok: boolean }) => void;
}

export { ObservabilityConfig };
