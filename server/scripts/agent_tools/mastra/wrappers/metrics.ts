import type { MetricsConfig } from './metrics.config.js';

/** 接收 Mastra 指标事件的上下文接口。 */
interface MetricsContext {
  /** 发送一个具名指标值，可附加标签属性。 */
  emit(name: string, value: number, options?: Record<string, unknown>): unknown;
}

/** 进程内的简单计数器；进程重启后数据会清空。 */
class Metrics {
  private counters = new Map<string, number>();

  /** 创建计数器集合，并应用配置中的命名空间与前缀。 */
  constructor(private readonly config: MetricsConfig) {
    if (!config.namespace) throw new Error('Metrics namespace is required');
    if (config.prefix === undefined) throw new Error('Metrics prefix is required');
  }

  /** 将指定指标累加给定数值，并返回累加后的结果。 */
  increment(name: string, value: number): number {
    if (!Number.isFinite(value)) throw new Error('Metric increment must be finite');
    const key = `${this.config.namespace}.${this.config.prefix}${name}`;
    const next = (this.counters.get(key) ?? 0) + value;
    this.counters.set(key, next);
    return next;
  }

  /** 返回当前所有计数器的快照，键名包含命名空间和前缀。 */
  snapshot(): Record<string, number> { return Object.fromEntries(this.counters); }
}

/** 将自定义指标发送到当前 Mastra trace 提供的 MetricsContext。 */
function emitMastraMetric(
  context: MetricsContext,
  name: string,
  value: number,
  tags?: Record<string, string>,
  options: Record<string, unknown> = {},
) {
  return context.emit(name, value, { ...options, ...(tags ? { attributes: tags } : {}) });
}

export { emitMastraMetric, Metrics };
export type { MetricsContext };
