/** 与 Mastra prepareStep 对齐的逐步工具约束。 */
export interface AgentStep {
  /** 当前步骤可使用的工具子集，空数组表示不开放工具。 */
  activeTools?: string[];
  /** 禁用所有工具或强制使用一个指定工具。 */
  toolChoice?: 'none' | {
    /** 指定的调用类型。 */
    type: 'tool';
    /** 本步唯一允许的工具。 */
    toolName: string;
  };
}

/** 由调用方控制的一轮执行。 */
export interface AgentRunOptions {
  /** 由宿主提供的可信首轮 PNG 字节，不接受模型指定文件路径。仅用于声明支持图片的后端。 */
  inputPng?: Uint8Array;
  /** 取消模型请求并阻止后续工具执行。 */
  abortSignal?: AbortSignal;
  /** 每步重新读取宿主业务状态。 */
  prepareStep?: () => AgentStep | undefined;
  /** 顺序接收文本、工具及用量等事件；异常中止本轮。 */
  onEvent?: (type: string, data: object) => void | Promise<void>;
}

/** 面向业务的最小调用结果。 */
export interface AgentResult {
  /** 最终回复，不含中间工具协议。 */
  text: string;
}

/** 一个绑定角色、能力和模型的执行实例。跨轮记忆由宿主显式选择。 */
export interface AgentSession {
  /** 执行一项任务，过程中可通过 onEvent 获取增量事件。 */
  generate(prompt: string, options?: AgentRunOptions): Promise<AgentResult>;
}
