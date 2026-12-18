# lilanode 版本更新说明(题目版本号是该改动之前的最后一个git版本号，用于比较父 repo 已提交记录里是否包含此改动)

## `3c9843d` · 千问音色复刻

[voice_design.ts](server/scripts/speech/voice_design.ts) 的 `createQwenVoiceDesign` 新增 `clone({ targetModel, prefix, audio })`，支持用公网 HTTP(S) 地址或 WAV、MP3、M4A 的 Base64 Data URI 复刻声音。本地文件上限为 10 MiB。宿主可用 `isQwenCloneAudio` 校验传输格式。创建返回音色 ID 和目标模型，不包含预览音频。请求失败时不自动重试，错误不包含密钥或参考音频。

已有调用方无需调整。`list(pageIndex, pageSize)` 仍只列出设计音色，需要同时显示复刻音色时传入第三个参数 `true`，`hasMore` 仍根据云端原始分页长度计算。

## `3e52901` · 千问设计音色

[voice_design.ts](server/scripts/speech/voice_design.ts) 新增 Qwen-Audio-TTS/CosyVoice 音色设计 HTTP 客户端，可创建 WAV 预览并分页查询设计音色。默认使用北京 `dashscope.aliyuncs.com`，可注入北京业务空间专属 endpoint、fetch 和超时。列表过滤掉不含 `-vd-` 的复刻音色，并依据原始页长度返回 `hasMore`。所有请求不自动重试，错误不包含原始响应、传输错误或密钥。

宿主可调用 `createQwenVoiceDesign(apiKey, fetchImpl?, { endpoint?, timeoutMs? })`。列表页码从 0 开始；返回预览音频为 WAV base64。该客户端不新增依赖，也不影响现有语音合成接口。

## `3f86ba8` · 语音合成

[synthesis.ts](server/scripts/speech/synthesis.ts) 新增 `SpeechService`、ElevenLabs 和千问适配器。宿主传入 ElevenLabs 客户端或千问合成器工厂，即可查询音色并将文本合成为音频 Buffer。可传原生选项，也可直接使用客户端或工厂。千问默认列出部分 3.1 Flash 音色，宿主可提供自己的音色目录。

使用新接口的宿主需自行安装对应 SDK 并提供凭据。已验证 `@elevenlabs/elevenlabs-js@2.84.0` 和 `dashscope-sdk-nodejs@0.1.0`。现有调用方无需安装新包或迁移数据。

[初始化脚本](scripts/initialize_workspace.cjs) 补装依赖时不再传递父级 npm 导出的 `npm_config_allow_scripts`，避免 npm 12 拒绝项目安装。允许执行的安装脚本仍由目标项目配置。

## `600aba8` · 对话搜索参数

[llm_chat_store.ts](server/scripts/sqlite/llm_chat_store.ts) 新增可选字段 `searchEntryId` 和 `searchMaxCalls`，用于恢复每个对话独立选择的搜索连接和调用次数。沿用现有 JSON，无需迁移表。旧对话缺少这两个字段时由宿主提供默认值。使用严格校验的宿主需接受新增字段，并在执行前核对连接权限和次数范围。公共库不替宿主决定哪些条目可见。

## `9c90174` · 多条搜索连接与对话搜索开关

本次支持多条搜索连接、按连接测试和持久化对话的搜索选项。没有新增 npm 依赖或 SQLite 表。

### 变更及原因

| 文件 | 变更原因与影响 |
| --- | --- |
| [settings.ts](server/scripts/agent_tools/search/settings.ts) | 原来的单份设置和 GLM 密钥无法区分同一服务的多个账户。新增 `searchEntries()` 和 `changeSearchEntry()`，按稳定 ID 管理名称、参数、凭据和唯一启用项。列表只返回 `hasKey`。 |
| [glm.ts](server/scripts/agent_tools/search/glm.ts) | 测试非启用项时需要使用该项自己的密钥。调用时按 `options.entryId` 查找凭据，指定的条目不存在时不会借用其他密钥。 |
| [probe.ts](server/scripts/agent_tools/search/probe.ts) | 同一服务的不同配置需要独立测试。新增可选的第四个参数 `settings`，指定条目时采用其结果条数并按 `entryId` 保存测试记录。Codex 的 `default` 交由 CLI 选择模型。 |
| [results.ts](server/scripts/agent_tools/search/results.ts) | 检索只依赖运行时的可选 `webSearch` 方法。参数类型收窄为 `Pick<AgentRuntime, 'webSearch'>`，原有完整运行时仍可传入。GLM 可传空对象，Codex 需要提供该方法才能取得结果。 |
| [llm_chat_store.ts](server/scripts/sqlite/llm_chat_store.ts) | 增加可选布尔字段 `LLMChatSettings.webSearch`，避免读取对话时丢失开关。沿用原有 settings JSON。旧记录无此字段，宿主应仅在值为 `true` 时启用。存储层不会主动发起检索。 |

### 调用方适配

1. **只读取当前配置**的应用可继续调用 `searchSettings()`。向检索函数传递完整快照，保留可选的 `entryId`。当 `provider` 为 `off` 时停止搜索。采用严格校验的应用需允许新字段。
2. **管理配置**的应用应先升级所有写入端。用 `searchEntries()` 读取 `{ entries, activeId }`。新增或编辑时用 `SEARCH_ENTRY.parse({ name, settings })` 校验，再调用 `changeSearchEntry(adminId, { action: 'save', id, value })`。新增时省略 id，编辑 GLM 时省略 apiKey 可保留原密钥。使用 `activate` 搭配 id 启用，传 null 停用。使用 `delete` 搭配 id 删除，删除启用项会关闭搜索。变更失败可能返回 undefined。
3. **测试指定条目**时，把 `{ ...entry.settings, entryId: entry.id }` 作为 `probeSearch` 第四个参数。第三个参数在 GLM 下传 undefined，Codex 下传宿主已授权的账户和模型。旧测试记录没有 entryId，按服务区分。测试会调用真实服务。
4. **管理内部密钥**的应用须在普通模型密钥的列表和删除接口中保护 `internal:search-entries`，并继续保护旧设置、旧密钥和测试记录。请勿将密钥或解密后的存储内容传给客户端。

### 数据迁移与回滚

首次读取只映射旧配置。首次成功变更多条目配置时，库把列表、密钥和启用状态加密写入 `internal:search-entries`，随后删除旧的 `internal:search-settings` 和 `internal:glm-search-key` 记录。旧版 `saveSearchSettings()` 只适用于迁移前的单配置，迁移后不要混用两套写入接口。升级前备份数据库和配套加密密钥。旧版本无法读取新列表，回滚时需恢复匹配的备份。
