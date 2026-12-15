/** 释放一个已启动的服务或存储。 */
type ShutdownHandler = () => void | Promise<void>;

/** 管理服务器退出时供各模块注册和接收通知的生命周期处理器。 */
export class ShutdownLifecycleManager {
  /** 启动时登记，停机时从最后一项开始释放。 */
  private readonly handlers: ShutdownHandler[] = [];
  /** 防止并发请求重复执行清理。 */
  private shutdownStarted = false;

  /** 注册服务器停机时要通知的模块处理器。 */
  public registerShutdownHandler(handler: ShutdownHandler): void {
    if (this.shutdownStarted) {
      throw new Error('Shutdown lifecycle has already started');
    }
    this.handlers.push(handler);
  }

  /** 按初始化的逆序释放资源，所有模块都有机会收尾。 */
  public async notifyShutdown(): Promise<void> {
    if (this.shutdownStarted) return;
    this.shutdownStarted = true;
    const errors: unknown[] = [];
    for (const handler of this.handlers.reverse()) {
      try { await handler(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, '服务器停机处理失败');
  }
}

let shutdownLifecycleManager: ShutdownLifecycleManager | undefined;

/** 初始化唯一的服务关闭生命周期管理器。 */
function initializeShutdownLifecycleManager(): void {
  if (shutdownLifecycleManager !== undefined) throw new Error('ShutdownLifecycleManager has already been initialized');
  shutdownLifecycleManager = new ShutdownLifecycleManager();
}

/** 获取已初始化的服务关闭生命周期管理器。 */
function getShutdownLifecycleManager(): ShutdownLifecycleManager {
  if (shutdownLifecycleManager === undefined) throw new Error('ShutdownLifecycleManager has not been initialized');
  return shutdownLifecycleManager;
}

export { initializeShutdownLifecycleManager, getShutdownLifecycleManager };
export type { ShutdownHandler };
