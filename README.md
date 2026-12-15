# all-you-need

面向国内内容平台的统一运营工作台：把采集、分析、发布、评论、回复和交易会话抽象成一套接口，并为 Web 管理台和 Agent MCP 提供同一份能力矩阵。

当前版本：v0.0.1（演示骨架）

## 已完成

- 7 个国内平台的能力矩阵：抖音、小红书、哔哩哔哩、视频号、快手、微博、闲鱼。
- PlatformAdapter 抽象：平台适配器可以进程内实现，也可以作为独立 sidecar 运行。
- 统一数据结构：帖子、评论、分页结果、写入结果和连接健康状态。
- Express Web 管理台：能力矩阵、上游许可证边界、评论样本、任务草稿和 MCP 配置说明。
- MCP stdio server：list_platform_capabilities、list_recent_tasks、prepare_platform_action、list_demo_comments。
- SQLite 本地任务存储。v0.0.1 所有写操作均为 dry_run，不会登录、采集或写入真实平台。

## 运行

需要 Node.js 22.13+（使用无需实验开关的内置 node:sqlite）。

    npm install
    npm run typecheck
    npm test
    npm run dev

打开 http://127.0.0.1:3417。

启动 MCP：

    npm run mcp

## MIT 优先与上游边界

本仓库优先选择 MIT 项目作为适配器和协议参考，但“上游项目是 MIT”不等于其引用的每个文件、依赖或平台接口都自动可再发布。src/domain/sources.ts 和 Web 的“上游连接器状态”页记录了每个项目的许可证、用途、限制和调研时的 commit 基线。

优先评估：

- cv-cat/catbus：多平台统一命令和数据模型，MIT；README 另有仅学习研究声明，商用前需确认。
- CipherNoct/douyin-cli：MIT；抖音评论读取、顶层评论和回复。
- Tommyapi/OpenMediaCrawl：MIT；采集任务和 Web UI。复用前审查 catbus、BilibiliApis 等来源。
- nobiyou/wx_channel：MIT；视频号只读采集和评论分页读取。
- DoLovya/pyxianyu：MIT；闲鱼交易会话消息，不是公开评论。

可选 sidecar：xpzouying/xiaohongshu-mcp 为 Apache-2.0，包含小红书发表评论和回复工具；如纳入需保留 Apache-2.0 和 NOTICE 要求。

暂不并入：GPL 项目、未声明许可证的项目，以及只能证明旧接口的代码。闲鱼的买家沟通建模为 send_message，不伪装成 post_comment。

## API 约定

Web API 当前使用 /api/v1 前缀：GET /api/v1/health、GET /api/v1/platforms、GET /api/v1/sources、GET /api/v1/comments、GET /api/v1/tasks、POST /api/v1/tasks。

写任务需要先落成 dry-run 草稿。未来接入真实适配器时，仍应先根据能力矩阵和账号授权检查，再执行平台写操作。

## 下一步开发计划

### v0.0.2：只读连接器与真实数据管线

1. 把 PlatformAdapter 注册表、账号连接和会话存储补齐。
2. 先接入 MIT 优先的 catbus/OpenMediaCrawl 采集 sidecar：抖音、小红书、B 站、快手、微博。
3. 接入 wx_channel 的视频号只读采集，统一帖子、评论、回复分页模型。
4. 增加 PostgreSQL/SQLite 可切换的采集任务、去重、游标和失败重试。
5. 将原始数据和规范化数据分层保存，保留 raw 字段便于协议变化时回放。

### v0.0.3：可审核的评论工作流

1. 把评论分析拆成情感、意图、风险、是否需要人工跟进四个字段。
2. 先开放抖音的评论/回复执行器（基于 MIT 的 douyin-cli/catbus 行为验证），默认人工审核。
3. 快手接入 KwaiGrow-Assistant 的浏览器 PoC 作为实验适配器，只开放顶层评论，标记高风险和易失效。
4. 小红书以 Apache-2.0 MCP 作为可选 sidecar，不复制代码，增加 NOTICE 和版本锁定。
5. 增加审批状态机：draft → approved → executing → succeeded/failed，并记录账号、目标和幂等键。

### v0.0.4：微博与闲鱼边界能力

1. 微博先完成只读评论和内容采集；旧 MIT SDK 仅作为接口形状参考，必须实测当前 OAuth/端点后再开放写入。
2. 闲鱼接入 MIT pyxianyu 的交易会话收发，单独使用 Conversation 模型。
3. 加入限速、重试、登录态过期、风控和人工接管事件。

### v0.1.0：统一分发与 MCP 产品化

1. 支持多账号、工作区、凭证加密和最小权限能力声明。
2. 提供采集→分析→审核→分发的可追踪工作流，支持批量任务和计划任务。
3. MCP 增加只读查询、创建草稿、提交审批和查看执行结果的工具；真实写工具默认关闭。
4. 增加 OpenAPI、审计日志、指标、结构化错误码和回放测试。
5. 对每个平台建立协议 fixture 和契约测试；接口失效时自动降级到只读或 dry-run。

## 许可

本项目代码采用 MIT 许可证。上游项目的许可证、版权声明和额外用途限制仍分别适用，详见 THIRD_PARTY.md。
