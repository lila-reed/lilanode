/** 带版本号且内容固定的公共资源。 */
export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

/** HTTP 处理器返回的完整响应。 */
export interface HTTPResponse {
  /** HTTP 状态码。 */
  statusCode: number;
  /** 业务响应头。 */
  headers: Record<string, string>;
  /** 已按响应类型编码的正文。 */
  body: string;
}
