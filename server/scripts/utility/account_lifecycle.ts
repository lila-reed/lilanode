import { getLogManager } from './log_manager.js';

/** 房间服务接收的账号和登录会话变更。 */
export interface AccountLifecycleHandlers {
  /** 在删除账户提交后关闭保留了此账户座位的房间。 */
  deleteUser: (userId: number) => void;
  /** 在旧登录会话被撤销后立即断开其连接。 */
  revokeSession: (token: string) => void;
}

/** 当前启动的房间服务。 */
const handlers = new Set<AccountLifecycleHandlers>();

/** 订阅生命周期事件，停机时调用返回函数解除订阅。 */
export function subscribeAccountLifecycle(listener: AccountLifecycleHandlers): () => void {
  handlers.add(listener);
  return () => { handlers.delete(listener); };
}

/** 同步通知每个服务；其中一个失败时仍通知其他服务。 */
function notifyAccountLifecycle(callback: (listener: AccountLifecycleHandlers) => void): void {
  for (const listener of handlers) {
    try {
      callback(listener);
    } catch (error) {
      getLogManager().error('account_lifecycle.ts', '处理账号生命周期事件失败', { error });
    }
  }
}

/** 让所有游戏清理已删除账户所在的房间。 */
export function notifyUserDeleted(userId: number): void {
  notifyAccountLifecycle(listener => listener.deleteUser(userId));
}

/** 让所有游戏断开被撤销的会话。 */
export function notifySessionRevoked(token: string): void {
  notifyAccountLifecycle(listener => listener.revokeSession(token));
}
