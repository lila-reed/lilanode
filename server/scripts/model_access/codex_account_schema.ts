import { z } from 'zod';

/** 同一 ID 对应一个专用目录，限制大小写以免 Windows 目录别名。 */
export const CODEX_ACCOUNT_ID = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/);
/** 不接受令牌、密钥、路径或自定义端点。 */
export const CODEX_ACCOUNTS = z.array(z.strictObject({
  /** 稳定的本机凭据标识。 */
  id: CODEX_ACCOUNT_ID,
  /** 独立 CLI 配置中的账户别名。 */
  name: z.string().trim().min(1).max(64),
  /** 供独立命令和测试校验的用户 ID，网站连接由后台管理。 */
  allowedUserIds: z.array(z.int().positive()),
  /** 显式允许网站管理员将此订阅分配给 AI 用户。默认不开放。 */
  webEnabled: z.boolean().optional(),
  /** 省略时由登录的 Codex CLI 选择模型。 */
  model: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/).optional(),
})).refine(list => new Set(list.map(item => item.id)).size === list.length, 'Codex 账户 ID 重复');

/** 由管理员配置的本机订阅账户。 */
export type CodexAccount = z.infer<typeof CODEX_ACCOUNTS>[number];
