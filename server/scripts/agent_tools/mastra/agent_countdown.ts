import { MILLISECONDS_PER_SECOND, UNLIMITED_AGENT_LIMIT } from './agent_constants.js';

/** 倒计时当前读数，用于工具和比赛页。 */
interface AgentCountdownSnapshot {
  /** 尚可使用的毫秒数，null 表示不限时。 */
  remainingMs: number | null;
  /** 有工具在执行或排队，倒计时暂不扣减。 */
  paused: boolean;
}

/** 每个已启动的任务各有一个单调时钟，工具调用重叠的部分只暂停一次。 */
class AgentCountdown {
  /** 上一个计时区间开始时的剩余额度。 */
  private remainingMs: number | null;
  /** 最近一次开始扣减额度的单调时间。 */
  private resumedAt: number;
  /** 尚未完成的工具调用数，涵盖服务端工具队列。 */
  private activeTools = 0;
  /** 任务结束后冻结读数。 */
  private stopped = false;

  /** 任务获得运行席位后开始计时。 */
  public constructor(timeLimitSeconds: number, private readonly now = () => performance.now()) {
    this.remainingMs = timeLimitSeconds === UNLIMITED_AGENT_LIMIT ? null : timeLimitSeconds * MILLISECONDS_PER_SECOND;
    this.resumedAt = now();
  }

  /** 计算当前额度，内部保留亚毫秒精度。 */
  private readRemaining(now: number): number | null {
    if (this.remainingMs === null || this.stopped || this.activeTools) return this.remainingMs;
    return Math.max(0, this.remainingMs - (now - this.resumedAt));
  }

  /** 获取可传输的读数，正数向上取整以保留到期边界。 */
  public snapshot(): AgentCountdownSnapshot {
    const remaining = this.readRemaining(this.now());
    return {
      remainingMs: remaining === null ? null : Math.ceil(remaining),
      paused: remaining !== null && remaining > 0 && !this.stopped && this.activeTools > 0,
    };
  }

  /** 检查调用资格并暂停计时。 */
  public beginTool(allowAfterTimeout: boolean): boolean {
    const remaining = this.readRemaining(this.now());
    if (this.stopped || (remaining === 0 && !allowAfterTimeout)) return false;
    this.remainingMs = remaining;
    this.activeTools++;
    return true;
  }

  /** 任一获准调用完成后减少计数，最后一次完成时恢复倒计时。 */
  public finishTool(): void {
    if (--this.activeTools === 0) this.resumedAt = this.now();
  }

  /** 结束计时并返回要归档的读数。 */
  public stop(): AgentCountdownSnapshot {
    this.remainingMs = this.readRemaining(this.now());
    this.stopped = true;
    return this.snapshot();
  }
}

export { AgentCountdown };
export type { AgentCountdownSnapshot };
