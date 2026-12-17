# v0.0.1 交付验收手册

本文把“代码可用”“运行时声明支持”和“真实账号端到端成功”分开记录。任何命令目录或 schema 检查都不能代替平台请求验证。本地离线检查不会登录平台，也不会发布或发送内容。

## 验收范围与架构边界

- `server/task-contract.mjs` 定义平台、账号、五类任务字段、参数约束及 Catbus 命令参数映射。它属于应用核心契约，不依赖 Web、MCP 或 Catbus 实现。
- `server/service.mjs` 编排账号双凭证门禁、能力探测、任务保存、参数预览、执行前检查、间隔限制、结果与操作日志。
- `server/catbus-adapter.mjs` 通过子进程和标准输入/输出适配 Catbus CLI；此仓库不包含或修改 Catbus 源码，也不启动其 Web 服务。
- `server/connectors/supplements.mjs` 隔离可选 ATP 微博扫码兼容路径；Cookie 只从子进程输出传入 Catbus 标准输入，不落入工作台数据文件。
- `server/http.mjs` 是 Web API 适配器；`src/mcp/server.mjs` 是可配置 API URL 的 stdio MCP 客户端；`server/mcp-http.mjs` 是带 Bearer 鉴权的 HTTP MCP 适配器。两种 MCP 入口共享 `server/mcp-contract.mjs` 工具名、字段及 JSON Schema。
- `server/storage.mjs` 将本地元数据持久化至忽略跟踪的 `data/runtime.json`。平台登录凭证由 Catbus 管理；本项目不承诺 Catbus 凭证文件具备应用层加密。
- `public/` 是 Web 工作台，和 Node 服务同端口运行；开发模式监听文件变化并自动刷新。

依赖方向：Web、HTTP MCP、stdio MCP → 服务/契约 → Catbus CLI 或本地存储。平台协议和进程调用留在 adapter/connector 外围，不让任务契约依赖 Catbus 细节。

## 启动和配置

要求 Node.js `>=22.22.2`、npm。Rust/Cargo 已安装在开发环境（`rustc 1.100.1`、`cargo 1.100.0`）；v0.0.1 当前运行时依赖是 Node 与 Catbus CLI，没有本项目 Rust crate，也没有启动 Catbus Web 服务的步骤。

```sh
npm ci
npm run dev
```

打开 <http://127.0.0.1:3417>。本地 Agent 可在服务运行时执行 `npm run mcp:stdio`。stdio 默认请求 `http://127.0.0.1:3417`，可用 `ALL_YOU_NEED_API_URL` 指向局域网可访问的 API 根 URL。HTTP MCP 在工作台设置页配置独立监听地址、端口、路径和至少 32 字符的 Bearer token。

主要环境变量：

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Web/API 监听地址 |
| `PORT` | `3417` | Web/API 端口 |
| `CATBUS_BIN` | `node_modules/.bin/catbus` | Catbus CLI 可执行文件覆盖项 |
| `CATBUS_HOME` | `~/.catbus` | Catbus 自身登录态目录覆盖项 |
| `CATBUS_COMMAND_TIMEOUT_MS` | `120000` | 普通 Catbus 命令超时 |
| `ALL_YOU_NEED_DATA_DIR` | 项目 `data/` | 工作台元数据存储目录 |
| `ALL_YOU_NEED_API_URL` | `http://127.0.0.1:3417` | stdio MCP 使用的 API 根 URL |

更改监听至 `0.0.0.0` 会暴露 Web/API 给局域网；MCP HTTP 访问需配置鉴权令牌。不要将令牌或 Cookie 粘贴到日志、提交或截图中。

## 账号双重认证验收

1. 在账号管理里选择 Catbus 支持的平台并提交 Cookie。响应只包含元数据与状态。
2. 开始二维码登录，确认服务呈现实际二维码；扫描并在 App 确认。
3. Catbus 的 Cookie 身份和扫码会话身份必须在线，且 user ID 匹配，账号才变为 `ready`。
4. 执行任务时后端重新检查两种会话。身份变化、失效或不匹配都要拒绝执行并要求重新认证。
5. 确认取消会停止登录子进程，清除临时文件和锁状态；完成登录时旧的异步回调不能覆盖取消结果。
6. 检查 Web API、HTTP MCP、stdio MCP 账号读取都没有 Cookie、Token、Secret、Authorization、Credential 或 session 正文。

视频号未映射至当前 Catbus CLI，本版本不把它标记为 Catbus 登录可用。

## 五类任务验收矩阵

每类先做参数预览，再检查平台实际 Catbus 命令是否声明相应字段，最后才考虑使用者显式授权的真实请求。创建任务和参数预览不会请求平台；执行任务会请求平台，MCP 必须 `confirmed=true`。

| 类型 | 必填/约束 | 执行行为 | 常见拒绝条件 |
| --- | --- | --- | --- |
| `collect` 采集 | `searchTerm`、`searchTime`、`targetCount`；数量是 1–1,000,000 整数 | 搜索并保留结果预览；不足目标数标记 `partial` | 平台命令未注册、时间范围或 `--limit` 不受支持 |
| `publish` 发布 | 标题/正文/视频/图片至少一项；视频与图片不能混传 | 按 Catbus help 支持情况传入标题、正文、媒体、标签、可见性、计划时间等 | 未填内容、不兼容媒体、平台未声明字段 |
| `comment` 评论 | 帖子目标 `target`、评论 `text` | 向指定帖子发一条评论 | 评论命令未注册或 Catbus 缺少命令 |
| `reply` 回复 | 帖子目标、回复正文、`commentId`；根评论 ID 可选 | 回复指定评论；仅在 Catbus help 暴露 `--reply-to` 时启用 | 平台命令不支持回复参数 |
| `message` 会话消息 | 正文和且仅一个 `recipientId`/`conversationId`；`itemId` 仅闲鱼收件人上下文 | 给目标用户或会话发送消息 | 平台命令未注册、参数冲突或命令缺少对应选项 |

`executionInterval` 表示两次执行尝试之间的最短间隔，支持秒数或 `s/m/h`（例如 `30s`、`1.5m`、`1h`），不表示后台自动重复调度。执行间隔当前只在再次点击执行时实施冷却。

## MCP 契约验收

HTTP MCP 与 stdio MCP 的 `tools/list` 必须使用同一 `mcpTools` 对象，并具备下列工具：

- `list_platforms`：动态能力与本机运行时目录，明示注册不等同于实测。
- `list_accounts` / `get_account`：账号资料，不得返回凭证正文。`list_accounts` 可按平台及状态筛选。
- `list_tasks` / `list_operation_logs`：只读记录查询。日志 limit 最大 1,000，任务 limit 最大 500。
- `create_task`：按五种 kind 的条件 schema 和后端 `normalizeTask` 二次校验。collection 的关键词、范围、总量必填；publish 至少一类内容；comment/reply 目标与正文必填；reply 还要求评论 ID；message 必须且只能选择接收人或会话之一。
- `execute_task`：要求 `confirmed=true`，服务层执行前重新做账号双认证和动态命令能力检查。

HTTP MCP 通过工作台配置的 Bearer token 验证请求。stdio 使用 `ALL_YOU_NEED_API_URL` 请求工作台 API；API 错误按 `{error:{code,message}}` 格式解包并显示具体原因。

## 本地自动验收

```sh
npm run check
npm test
```

测试通过时应看到 JavaScript 语法检查通过，且所有 node:test 用例为 `pass`、`fail 0`。当前检查结果为 `npm test` 54/54、`npm run check` 36 个文件；测试使用 fake Catbus 子进程和临时数据目录，不会访问社交平台。覆盖二维码取消/超时与迟到回调、Cookie/扫码身份匹配、凭证不进入元数据、五类任务字段映射与参数拒绝、账号状态重检、执行间隔、采集 partial 结果、HTTP 输入格式和跨来源写门禁、MCP 共享 schema 与任务条件必填校验。

## 真实账号逐平台验收记录

下面状态仅能由使用者本人账号上的真实操作更新。每个平台、每种任务分别记录。`命令已注册`、`参数可映射`、`账号 ready` 不得写成 `实测通过`。

| 平台 | Cookie+扫码同一身份 | 采集 | 发布 | 评论 | 回复 | 消息 | 最近实测证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 抖音 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 本地隔离测试不算实测 |
| 小红书 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 本地隔离测试不算实测 |
| 哔哩哔哩 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 本地隔离测试不算实测 |
| 视频号 | 当前 Catbus 不支持 | 不支持 | 不支持 | 不支持 | 不支持 | 不支持 | 等待独立 connector |
| 快手 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 本地隔离测试不算实测 |
| 微博 | ATP 可选扫码路径待本机检查 | 未测 | 未测 | 未测 | 未测 | 未测 | 需要 ATP 可执行程序和用户账号确认 |
| 闲鱼 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 本地隔离测试不算实测 |

证据应记录日期、平台、任务类型、输入形式和成功/失败结果；不得记录 Cookie、私信正文或其他用户数据。先使用无敏感数据的搜索词和用户自有帖子；发送/发布测试须由用户明确确认并遵守平台规则。

## 依赖与许可证

`catbus-cli@0.3.0` 是声明的 npm 主运行依赖，锁文件固定其依赖树。Catbus 源码不在本项目被修改。ATP 和 `xiaohongshu-mcp` 是由安装脚本固定版本并放入被忽略 `.local-tools/` 的外部运行时，依赖页和平台能力页会显示它们是否可用及实际路由。平台连接列出的其余项目是参考，除非 package manifest/lockfile 与 adapter 调用均能证明，否则不得称为已接入。

第三方来源、许可证状态和审查说明见 [THIRD_PARTY.md](../THIRD_PARTY.md)。不引入未授权或无许可证代码。项目许可证为 GPL-3.0-or-later。

## 版本交付步骤

1. 修改代码后运行 `npm run check`、`npm test`。
2. 更新 `docs/DEVELOPMENT.md` 的 checkpoint 与测试数；能力状态有变化时同步 `README.md`、工作台动态能力描述及本手册矩阵。
3. `git diff --check`，查看暂存差异确保无 Cookie、令牌、私信或本地数据。
4. 提交描述清楚的 commit。只有用户请求且远端已配置/授权时才推送；每个平台实测通过后分批提交并记录证据。
5. 真实平台验证未执行时，在交付说明明确写“待真实账号验证”，不把隔离测试说成平台实测。
