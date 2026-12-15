/** Signal 配置，指定事件类型和可选目标线程。 */
class SignalsConfig {
  /** 创建配置实例；目标可用于标识事件应送达的线程或订阅方。 */
  constructor(options: Partial<SignalsConfig> = {}) {
    Object.assign(this, options);
  }

  /** 信号事件类型，用于区分任务更新、通知等事件。 */
  signalType!: string;

  /** 可选的信号目标，例如线程或订阅对象 ID。 */
  target?: string;
}

export { SignalsConfig };
