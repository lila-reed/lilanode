/** 本地 Metrics 计数器配置，定义指标命名空间和可选前缀。 */
class MetricsConfig {
  /** 创建配置实例；例如用 `namespace: 'billing'` 隔离业务指标。 */
  constructor(options: Partial<MetricsConfig> = {}) {
    Object.assign(this, options);
  }

  /** 指标名称的业务命名空间。 */
  namespace!: string;

  /** 拼接在指标名称前的前缀。 */
  prefix!: string;
}

export { MetricsConfig };
