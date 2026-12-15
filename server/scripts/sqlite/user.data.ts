/** 项目支持的用户身份。 */
enum EUserRole {
  SuperAdministrator = 'super_administrator',
  OrdinaryUser = 'ordinary_user',
  AIAgent = 'ai_agent',
  Bot = 'bot',
  Other = 'other',
}

/** 数据库中的用户记录。 */
interface UserRow {
  id: number;
  username: string;
  role: EUserRole;
  nickname: string;
  gender: string;
  bio: string;
  avatar_path: string | null;
  /** AI 账户创建时选择的基础资料 ID。 */
  ai_base_id?: string | null;
}

/** 数据库中的登录临时 ID 记录。 */
interface LoginSessionRow {
  id: string;
  user_id: number;
  username: string;
  role: EUserRole;
  nickname: string;
  gender: string;
  bio: string;
  avatar_path: string | null;
  created_at: string;
  last_access_at: string | null;
}

export {EUserRole, UserRow, LoginSessionRow}
