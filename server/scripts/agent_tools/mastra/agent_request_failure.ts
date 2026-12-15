import { classifyProviderError, providerErrorReason } from '@mastra/core/error';

const NETWORK_ERROR = /(?:ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|EPIPE|ETIMEDOUT|UND_ERR_\w+|fetch failed|cannot connect to API|other side closed|connection (?:reset|closed|error|refused)|network (?:request failed|error)|socket hang up|timed?\s*out)/i;
const QUOTA_ERROR = /余额不足|欠费|用量额度(?:不足|已用完)/;
const REJECTED_REQUEST = /模型服务拒绝生成/;

/** 按服务商响应和底层网络错误决定是否重试，返回可显示的说明。 */
function classifyAgentRequestFailure(error: unknown): { retryable: boolean; message: string } {
  const kind = classifyProviderError(error);
  const reason = providerErrorReason(error) ?? '';
  if (kind === 'quota' || QUOTA_ERROR.test(reason)) {
    return { retryable: false, message: '模型服务账户余额或可用额度不足，请补充额度后重新比赛。' };
  }
  if (kind === 'auth' || kind === 'model_rejected' || kind === 'invalid_request' || kind === 'tool_history_rejected'
    || kind === 'context_overflow' || REJECTED_REQUEST.test(reason)) {
    return { retryable: false, message: '模型服务拒绝请求，请检查模型权限、凭据或请求配置。' };
  }
  if (kind === 'rate_limited') return { retryable: true, message: '模型服务请求频率受限。' };
  if (kind === 'unavailable') return { retryable: true, message: '模型服务暂时不可用。' };
  const transport = error as { code?: unknown; cause?: { code?: unknown } } | undefined;
  if (kind === 'timeout' || NETWORK_ERROR.test(reason) || NETWORK_ERROR.test(String(transport?.code ?? transport?.cause?.code ?? ''))) {
    return { retryable: true, message: '连接模型服务失败或请求超时。' };
  }
  return { retryable: false, message: '模型请求执行失败，请查看选手工作记录后重试。' };
}

export { classifyAgentRequestFailure };
