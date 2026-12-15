/** JSON 配置和工作区共用的标识符格式。 */
const AGENT_ID_PATTERN = /^[a-z][a-z0-9_-]*$/;

/** 游戏配置中表示不设上限的值。 */
const UNLIMITED_AGENT_LIMIT = 0;

/** 任务时限以秒配置，服务端倒计时以毫秒计算。 */
const MILLISECONDS_PER_SECOND = 1_000;

/** 提交版本使用完整的 SHA-256 十六进制哈希。 */
const SOURCE_HASH_PATTERN = /^[a-f0-9]{64}$/;

/** 与工具清单和宿主处理器绑定的 ID。 */
const AGENT_TOOL = {
  getGameSpec: 'get_game_spec',
  readGameSpecHandler: 'read_game_spec',
  readBot: 'read_bot',
  saveBot: 'save_bot',
  editBot: 'edit_bot',
  testBot: 'test_bot',
  submitBot: 'submit_bot',
  finalizeBot: 'finalize_bot',
  listSubmissions: 'list_submissions',
  readSubmission: 'read_submission',
  compareSubmissions: 'compare_submissions',
  rollbackSubmission: 'rollback_submission',
  getRemainingTime: 'get_remaining_time',
} as const;

/** 工作区文件操作使用的 Node.js 错误码。 */
const FILE_NOT_FOUND = 'ENOENT';
/** 文本配置、源码和 JSON 工件统一使用的编码。 */
const UTF8_ENCODING = 'utf8';

export { AGENT_ID_PATTERN, AGENT_TOOL, FILE_NOT_FOUND, MILLISECONDS_PER_SECOND, SOURCE_HASH_PATTERN, UNLIMITED_AGENT_LIMIT, UTF8_ENCODING };
