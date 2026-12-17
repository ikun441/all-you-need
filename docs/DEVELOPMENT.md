# Development progress

This document is the handoff record for the v0.0.1 backend reconstruction. Update it when implementation or verification status changes so work can continue after a session restart.

## Current checkpoint

- The app is a local Node.js service. `serve.mjs` serves the Web UI and API on port `3417` by default; it can watch `public/` and refresh the page after frontend edits.
- The Web API, optional authenticated HTTP MCP endpoint, and stdio MCP server share the service layer and task contract.
- The task layer routes platform actions through the installed `catbus-cli@0.3.0`, with ATP and the pinned xiaohongshu-mcp binary behind connector boundaries for missing capabilities. Catbus's source has not been modified.
- The working tree is an active reconstruction. Inspect current code and UI before reporting that every surface is aligned.

## Account readiness contract

An account is callable only after both steps complete: (1) a Cookie has been submitted to Catbus and Catbus returns an account identity, and (2) a QR login completes for the same platform identity. The service checks both Catbus account aliases online and compares their user IDs before marking the account ready. It repeats the online checks before each task execution. Application API and MCP account responses expose account metadata, not Cookie contents.

Catbus owns the persistent platform login state. The app stores local account metadata, task records, logs, and MCP configuration in `data/runtime.json`; filesystem mode is restricted by the storage module. This is not application-level encryption of Catbus's credential files. Do not change Catbus source as part of this project.

Most QR logins use Catbus. The current Weibo compatibility path uses the pinned ATP executable to finish Weibo QR exchange, then imports its Cookie into Catbus; ATP can be overridden with `ATP_BIN`. Its temporary login directory is removed after completion. The dependency page reports whether ATP is installed and which platform subcommands it exposes. WeChat Channels has no Catbus platform mapping in this build.

## Five task types

The shared kinds are `collect`, `publish`, `comment`, `reply`, and `message`. The service derives the runnable command from the installed Catbus registry and command help, then maps the validated fields into command arguments. When Catbus lacks a route, the task router can select ATP for Weibo/Kuaishou comment and reply, Bilibili messages, or Xianyu collection, and xiaohongshu-mcp for Xiaohongshu comment and reply. An `implemented` registry entry or an installed sidecar is only a local route signal; it is not proof of a successful request against a real account. The Web capability page and MCP `list_platforms` response preserve this distinction.

Collection requires a search term, a platform-supported search time, and a positive integer target count. The service passes the count as a limit and marks the result `partial` when Catbus returns fewer items. Publication requires at least one content field and rejects incompatible media combinations. Comment and reply tasks require a post target and text; replies also require a comment ID and only run when Catbus exposes the needed reply option. Messages require text and exactly one recipient or conversation ID; an item ID is only valid as the Xianyu message context.

`executionInterval` is stored and enforced as a minimum delay between attempts. A recurring scheduler has not been implemented, so it must not be described as automatically repeating a task. Task creation and parameter preview do not call the platform. Executing a task is an external write/read and requires an explicit confirmation in the Web UI or MCP (`confirmed=true`).

## Capability and verification status

Use these separate states when reporting platform readiness:

1. **Reference found** — a GitHub project describes a capability. It is not installed or callable because of that fact alone.
2. **Command registered** — the installed Catbus runtime reports an `implemented` command. This is a local registry fact only.
3. **Contract mapped** — the task contract can validate and map the task's required parameters.
4. **Account ready** — Cookie and QR sessions passed online identity checks for the same account.
5. **Live verified** — a real, user-authorized platform request completed, with a recorded outcome.

Current implementation routes each task to the first available provider that passes the registry/help or supplement checks. Catbus remains the primary route; ATP supplements Weibo/Kuaishou comment and reply, Bilibili messages, and Xianyu collection; xiaohongshu-mcp supplements Xiaohongshu comment and reply. Exact parameter support is platform-specific and must be refreshed from `GET /api/platforms` after runtime changes. These are local route findings, not live verification results. WeChat Channels is unsupported by the current Catbus mapping.

No real account action was run as part of the isolated backend test suite. Do not mark a platform or task as live verified based on test fixtures, command catalogs, a successful login alone, or a successful parameter preview. Track live results per platform and per task kind once a user authorizes a real account check.

## Tests and local operation

```sh
npm run dev       # Web UI and API at http://127.0.0.1:3417
npm run check     # JavaScript syntax checks
npm test          # Isolated service, QR lifecycle, and task contract tests
npm run mcp:stdio # stdio MCP client for the local API
```

The isolated suite uses fake Catbus/ATP processes and local HTTP requests. It covers account readiness gates, identity mismatch, QR lifecycle, parameter mapping for all five kinds, interval throttling, collect partial-result behavior, supplemental connector cleanup and shared MCP schema. It does not make network calls to social platforms. At the 2026-12-17 checkpoint, `npm test` passed 54 tests and `npm run check` passed 36 JavaScript files. Run checks again after modifying the code. Detailed acceptance and real-account evidence criteria are in [ACCEPTANCE.md](ACCEPTANCE.md).

Set `CATBUS_BIN` only when intentionally pointing at another Catbus-compatible executable. `ALL_YOU_NEED_DATA_DIR` changes the app metadata location; `ALL_YOU_NEED_API_URL` changes the API base used by stdio MCP. The HTTP MCP listener is configured from the Web MCP page and requires a Bearer token.

## Dependencies and source review

`catbus-cli@0.3.0` is the declared npm runtime dependency. ATP, xiaohongshu-mcp, and pyxianyu are reproducibly installed external runtimes under `.local-tools/` by the setup scripts and are surfaced by `/api/dependencies`; they are not copied into the repository or bundled into Catbus. Other projects in `THIRD_PARTY.md` remain research references unless package manifest/lockfile and adapter calls prove otherwise. Before introducing a new runtime connector, verify its license at the pinned revision, source provenance, whether it can use the existing Catbus account session, its support for the unified task contract, and whether its capabilities have been exercised. Do not vendor unlicensed code.

## Next work

1. Keep the service available on `127.0.0.1:3417` when manual UI verification is needed; the Web/API and both MCP smoke checks are complete.
2. With user-owned accounts, verify each platform/task pair separately and record live evidence in `docs/ACCEPTANCE.md`; command registration, sidecar health, and parameter previews remain non-live states.
3. For any failed platform action, update only its connector and route status. Keep Catbus source untouched and do not lower the Cookie-plus-QR identity gate.
4. Add a separate connector for WeChat Channels only after a licensed implementation passes the same account, contract, and live verification gates.

## Handoff update template

For each continuation, append or revise the checkpoint with:

- Date and code areas changed.
- Commands/checks run and pass/fail counts.
- For every platform and task kind: registry status, parameter mapping status, account-ready status, and live outcome (or “not tested”).
- Dependencies added or removed, pinned versions, and license/source review outcome.
- Remaining blockers and the next concrete action.


## Update: 2026-12-17

- Reconciled HTTP and stdio MCP tool definitions by moving their shared schemas into `server/mcp-contract.mjs`. Account status filtering is available to both, and the operation log limit is consistently capped at 1,000.
- Added conditional JSON Schema requirements for all five task types and tests that assert the shared object is used and the runtime contract rejects incomplete input.
- Removed weaker duplicate task checks from stdio MCP; the backend task normalizer is the single runtime validation source.
- Fixed stdio MCP error extraction for the backend's nested `{error:{code,message}}` response shape.
- Added `docs/ACCEPTANCE.md` with implementation boundaries, local setup, account login acceptance, the five-task validation matrix, MCP criteria, platform-by-platform live verification template, and commit workflow.
- Environment observed: Node v26.13.1, npm 11.20.0, Rust 1.100.1, Cargo 1.100.0. Rust is installed, but v0.0.1 does not contain a Rust component or require Cargo to run.
- Verification: `npm run check` passed 31 files; `npm test` passed 44/44 with fake Catbus/ATP and isolated data. These results do not establish live platform support.
- Local smoke verification completed against `http://127.0.0.1:3417`; the Web/API service may be kept running with `npm run dev` for manual UI checks. HTTP MCP is disabled by default and can be enabled from the Agent/MCP page.

## 交付规范补充（2026-12-17）

### 功能范围和实现顺序

七个平台（抖音、小红书、哔哩哔哩、快手、微博、闲鱼、视频号）乘五类任务，共 35 个验收单元。逐项区分参考资料、运行时命令、统一参数映射、双重账号认证和真实平台执行。未接入项保留明确错误，不把目录检测当成真实操作通过。

优先顺序：账号扫码进程可靠性 → 五类任务统一参数 → 完整结果存储和导出 → Web/MCP 一致 → 小红书/微博补充驱动 → 逐平台报告 → Git 交付。所有平台协议留在 connector；Catbus 本体不能修改，CLI 保留，不恢复其 Web 服务。

### 任务与参数

| 类型 | 必填字段 | 可选和约束 |
| --- | --- | --- |
| collect | searchTerm、searchTime、targetCount | 范围按平台 help；目标 1–1,000,000，实际不足为 partial |
| publish | 至少一项正文/标题/图片/视频 | cover、tags、topics、mentions、poi、category、visibility、schedule；闲鱼 price/shipping/postage/originalPrice；图/视频互斥 |
| comment | target、text | 指定帖子的一条评论 |
| reply | target、text、commentId | rootCommentId 按平台支持情况 |
| message | text、recipientId/conversationId 二选一 | itemId 只适用闲鱼商品会话 |

执行间隔是同任务再次尝试的最短间隔，支持秒数或 s/m/h，1 秒至 30 天，不是周期调度。采集由运行时 limit 负责分页，返回不足不能重复同页凑数。预检不请求平台动作；执行需要 confirmed=true，并再次在线核验 Cookie 与扫码身份。同账号串行执行，重启中断任务不自动重放。

### 数据、结果和验收

账号凭证由 Catbus 持有；应用仅保存别名和 user ID 等元数据。目录 0700、文件 0600 是文件权限保护，不是应用层加密。结果预览最多 30 条，完整采集结果另行持久化，可分页/导出。日志和结果递归过滤凭证字段。每次执行保存 provider、时间、数量、结果状态及错误，作为 live 验收证据。

### 界面与接口

导航覆盖工作台、账号管理、平台连接、任务与分发、评论收件箱、操作日志、我的 Agent、Agent/MCP 和依赖管理。每个可执行按钮需真实 API，不能用样例数据冒充平台结果。二维码只返回真实图片，不能嵌入官网页面。取消/超时/服务重启应可重新登录；账号名可修改。

“我的 Agent”是本机系统助手：问答读取当前平台、账号、任务或依赖信息，不连接云模型；上传和输出文件存放在 `data/agent-workspace/` 隔离目录，最多 8 MiB 单文件上传，输出仅支持 TXT/Markdown/JSON/CSV。文件名经规范化，文件以 `0600` 写入，只能凭随机文件 ID 下载。`/api/agent/*` 全部要求 loopback 客户端地址，即使 Web 服务绑定 `0.0.0.0` 也不可通过局域网访问。

Agent 的终端页展示固定命令目录；服务端通过 `spawn` 且 `shell:false` 调用预先定义的程序和参数。每次先生成 120 秒有效的一次性确认令牌，执行时还要求 `confirmed:true`，并限制运行时长与输出字节数。当前命令包含 Git 状态/提交、Node 版本、语法检查和自动化测试；不会接受命令字符串、参数或任意 shell 脚本。新增命令必须保持固定参数、短超时、输出上限和显式确认，并增加路由/权限测试。

Agent API：`GET /api/agent/files` 列表，`POST /api/agent/files` 单文件 multipart 上传，`GET /api/agent/files/:id/download` 下载，`POST /api/agent/files/output` 保存输出，`POST /api/agent/ask` 系统问答，`GET /api/agent/commands` 获取白名单，`POST /api/agent/terminal/prepare` 预览并发放一次性确认令牌，`POST /api/agent/terminal/execute` 确认执行。上传 multipart 请求上限为 8 MiB 加 64 KiB framing，JSON 输出请求单独限制约 2.1 MB；请求在读取前检查 `Content-Length`，分块请求也会按实际字节数限流。

HTTP MCP 默认关闭，默认端口 3418；可自定义 bind、端口、URL/path 和 Bearer Token；局域网使用 0.0.0.0 与可达 IP。Web 默认 127.0.0.1:3417。HTTP 与 stdio 共享工具及条件必填 schema。新增 API 同步 Web、MCP、测试与文档。

### 继续开发记录（2026-12-18）

- 完成 Web/API、stdio MCP 和 HTTP MCP 本机冒烟：健康检查、平台/依赖/Agent 命令接口返回 200；stdio 初始化与工具目录成功；HTTP MCP 初始化返回协议 2025-03-26，工具目录 13 项，错误令牌返回 401，关闭后监听状态为 stopped。
- 单独安装并核验 pyxianyu `1.0.0`，固定提交 `6d666037df8d007443c0d8a83df0b928b57d9a0b`；其运行时状态为 available。安装脚本已支持已有 Python 3.13 虚拟环境的重复执行。
- 重新验证：`npm test` 54/54、`npm run check` 36 个文件、`git diff --check` 通过。pyxianyu 真实账号发送仍待使用者账号验收，不把 sidecar 可导入当作实测成功。

### 依赖与交付门槛

MIT 优先，兼容 Apache/GPL 可用。固定版本核查真实源码和许可证；无明确许可不复制源码。参考项目、已安装运行时、实际路由驱动必须分开显示。ATP 和 XHS 补充依赖需要可复现安装，不依赖已删除目录。

交付前：npm run check、npm test、真实 CLI registry/help 探测、Web/API/MCP 本机冒烟、git diff --check、忽略凭证和构建、文档同步、commit/push。真实平台验收受双重登录门槛约束；没有满足门槛的账号时记录具体阻塞，不降低门槛或伪报成功。
