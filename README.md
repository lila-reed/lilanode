# 公共组件

[版本更新与适配说明](CHANGELOG.md)

使用 Node.js 26。可复用父目录的 npm 安装，或在本目录执行 `npm install`。独立检查用 `npm run check` 和 `node scripts/check_modules.cjs`。模块只导入本目录内的文件、Node 内置模块和已声明的 npm 包。应用负责启动、权限、路由和停机。

- [模型目录](server/config/llms.json)、[LLM 协议](server/scripts/llm_apis/)与[候选路由](server/scripts/model_access/)。
- [Agent 运行时与搜索](server/scripts/agent_tools/)、[提示词与默认配置](server/config/agents/)、[服务端事件常量](server/scripts/contracts/agent_protocol.ts)。
- [数据库入口](server/scripts/sqlite/sqlite_manager.ts)管理公共表和连接。插件用 `registerSqliteExtension` 注册自己的存储，按需初始化、删除账号关联数据和重置。进程只加载自己注册的扩展。
- [日志与生命周期](server/scripts/utility/)、[协议类型](server/scripts/contracts/)。

[数据路径](server/scripts/utility/data_paths.ts)默认指向宿主项目根目录下的 `.bin/`。`AI_DATA_ROOT` 可指定绝对路径。持久文件包含密钥和私有历史，禁止托管为静态资源。
