# all-you-need

面向国内内容平台的本地运营工作台。项目把内容采集、评论分析、发布、评论回复和交易会话抽象成统一接口，为 Web 管理台与 Agent MCP 提供一致的数据结构和能力说明。

当前版本：**v0.0.1**（演示骨架）

## 当前范围

- 覆盖抖音、小红书、哔哩哔哩、视频号、快手、微博和闲鱼的能力矩阵。
- 提供平台适配器接口、统一帖子与评论结构、任务草稿和 MCP 工具。
- Web 工作台包含平台目录、任务队列、评论收件箱、账号管理、操作日志和 MCP 配置页；界面参考开源内容运营与收件箱产品，并由本项目独立实现。
- 使用 SQLite 保存本地任务、账号元数据和管理操作日志。平台 Cookie 与 Playwright storageState 使用本机生成的 AES-256-GCM 密钥加密保存。
- 账号可按平台与账号名称区分，任务草稿可关联账号；账号仍标记为“未验证”，保存登录态不代表平台连接成功。
- 所有平台操作目前均为 dry-run：不会登录、采集或向平台写入数据。

## 运行

需要 Node.js 22.13+（使用内置 node:sqlite）。

    npm install
    npm run typecheck
    npm test
    npm run dev

打开 [http://127.0.0.1:3417](http://127.0.0.1:3417)。开发模式会监视 TypeScript 与 public/ 下的页面资源；后端代码变动会重启服务，页面资源变动会自动刷新浏览器。

启动 MCP stdio server：

    npm run mcp

## 许可证与上游边界

本项目采用 **GNU GPL-3.0-or-later**。许可证正文见 [LICENSE](./LICENSE)。

上游项目用于协议、能力和界面交互研究，不代表它们已被复制进本仓库或成为运行依赖。THIRD_PARTY.md 记录了调研时的许可证、版本基线和使用边界；接入上游代码、依赖或素材前，需重新核对其具体文件、依赖树及许可要求。

MIT 项目仍是优先评估的适配器来源；GPL 项目也纳入参考范围。当前只把 GPL 项目作为独立参考，未复制其源码或纳入运行依赖。未声明许可证的项目不得直接复制或分发其代码。小红书 MCP 项目为 Apache-2.0，可作为独立 sidecar 评估，纳入时需遵守其许可证及 NOTICE 要求。

闲鱼交易沟通建模为 send_message 会话消息，不作为公开评论。平台能力表中的“上游支持”只代表找到参考实现，不代表当前代码已接通或可用。

## 使用声明

本项目仅供学习和研究参考，禁止将其用于违法犯罪或违反平台规则的行为。作者本人不对使用者不合规使用本项目造成的影响承担责任。

此段是项目用途说明，不构成 GPL-3.0-or-later 的附加限制，也不缩减该许可证授予的权利；软件的授权范围以 LICENSE 为准，具体使用仍须遵守适用法律法规。

## API

Web API 使用 /api/v1 前缀：

- GET /api/v1/health：服务状态。
- GET /api/v1/platforms：平台能力矩阵。
- GET /api/v1/sources：上游项目与许可证记录。
- GET /api/v1/comments：演示评论样本。
- GET /api/v1/tasks：本地任务草稿。
- POST /api/v1/tasks：创建 dry-run 任务草稿，可带 accountId；账号必须存在且属于所选平台。
- GET /api/v1/accounts：读取账号元数据，不返回任何登录态内容。
- POST /api/v1/accounts：保存 Cookie 或 Playwright storageState；仅允许本机同源 JSON 请求。
- DELETE /api/v1/accounts/:id：删除账号及其加密会话。
- GET /api/v1/logs：读取最近操作，可用 platform、status（success/failure）、accountId 与 limit 筛选。日志不会写入会话、正文或任务目标。

MCP stdio server 提供以下工具：

| 工具 | 用途 |
| --- | --- |
| list_platform_capabilities | 查询平台能力与上游接入状态 |
| list_accounts | 按 platform、status、limit 查询账号元数据 |
| get_account | 按 id 查询单个账号元数据 |
| list_operation_logs | 按 platform、accountId、status、limit 查询日志 |
| list_recent_tasks | 查询最近任务草稿 |
| prepare_platform_action | 用 platform、accountId 等参数创建 dry-run 草稿 |
| list_demo_comments | 获取模拟评论样本 |

Agent 可以先调用 list_accounts 获取不同平台的账号 ID，再将相应 accountId 传入 prepare_platform_action，最后用 list_operation_logs 查看结果。Web 与 MCP 使用项目目录下同一套本地数据。传入 accountId 时会检查账号是否存在及平台是否一致。MCP 账号查询只返回 ID、平台、名称、会话类型、状态及时间，不返回备注、Cookie、storageState、加密密文或密钥。

未来接入真实适配器时，应先依据能力矩阵和账号授权检查，再进入审批流程和平台执行阶段。

## 下一步开发计划

### v0.0.2：只读连接器与真实数据管线

1. 补齐适配器注册表、真实账号连接验证和授权状态管理。
2. 评估许可清晰的 catbus、OpenMediaCrawl 等采集 sidecar，并确认代码来源及依赖许可。
3. 接入 wx_channel 的视频号只读采集，统一帖子、评论和分页模型。
4. 增加 SQLite/PostgreSQL 可切换的任务存储、去重、游标和失败重试。
5. 分层保存原始数据和规范化数据，保留原始字段用于协议变化后的回放。

### v0.0.3：可审核的评论工作流

1. 将评论分析拆成情绪、意图、风险和人工跟进状态。
2. 先验证抖音评论与回复适配器，默认进入人工审核。
3. 快手先以浏览器自动化实验连接器验证顶层评论，并记录失效风险。
4. 将小红书 Apache-2.0 MCP 作为可选 sidecar，锁定版本并保留所需声明。
5. 增加审批状态机：draft → approved → executing → succeeded/failed，记录账号、目标和幂等键。

### v0.0.4：微博与闲鱼边界能力

1. 微博先完成只读采集；旧 SDK 只作接口形状参考，实测当前权限与端点后再评估写入。
2. 闲鱼评估 MIT pyxianyu 的交易会话收发，单独使用 Conversation 模型。
3. 增加限速、重试、登录态过期、平台风控和人工接管事件。

### v0.1.0：统一分发与 MCP 产品化

1. 支持多账号、工作区、凭证加密和最小权限能力声明。
2. 提供采集→分析→审核→分发工作流，支持批量任务和计划任务。
3. MCP 增加只读查询、创建草稿、提交审批和查看执行结果的工具；真实写工具默认关闭。
4. 增加 OpenAPI、结构化错误码、指标和回放验证；扩展现有本地操作日志以覆盖审批与执行阶段。
5. 为各平台建立协议样本和契约验证；接口失效时自动降级到只读或 dry-run。

## 开发参考仓库

下面列出本项目设计和实现过程中调研的仓库。这里只记录参考关系；不代表其代码或素材已复制到本项目。

### 平台协议与能力参考

| 仓库 | 许可证 / 状态 | 参考方向 |
| --- | --- | --- |
| [cv-cat/catbus](https://github.com/cv-cat/catbus) | MIT | 多平台 CLI、Agent 命令与统一数据模型 |
| [CipherNoct/douyin-cli](https://github.com/CipherNoct/douyin-cli) | MIT | 抖音评论读取、顶层评论与回复 |
| [xpzouying/xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp) | Apache-2.0，可选 sidecar | 小红书评论与 MCP 工具 |
| [cv-cat/BilibiliApis](https://github.com/cv-cat/BilibiliApis) | 未声明许可证；仅核查，不复制 | B 站接口能力参考 |
| [Tommyapi/OpenMediaCrawl](https://github.com/Tommyapi/OpenMediaCrawl) | MIT | 多平台内容采集和任务结构 |
| [nobiyou/wx_channel](https://github.com/nobiyou/wx_channel) | MIT | 视频号内容与评论只读采集 |
| [niuhuoshan/KwaiGrow-Assistant](https://github.com/niuhuoshan/KwaiGrow-Assistant) | MIT | 快手顶层评论浏览器自动化 PoC |
| [node-modules/weibo](https://github.com/node-modules/weibo) | MIT，旧接口参考 | 微博评论 API 形状；当前端点待验证 |
| [DoLovya/pyxianyu](https://github.com/DoLovya/pyxianyu) | MIT | 闲鱼交易会话消息 |
| [hanliang97/MatrixMedia](https://github.com/hanliang97/MatrixMedia) | GPL-2.0；仅作参考 | 多平台评论读取与回复能力 |
| [DoLovya/xianyu-mcp-server](https://github.com/DoLovya/xianyu-mcp-server) | README 声称 GPL-3.0，元数据待核验 | 闲鱼交易会话 MCP |

### 前端信息架构与交互参考

| 仓库 | 许可证 / 范围 | 参考方向 |
| --- | --- | --- |
| [inovector/mixpost](https://github.com/inovector/mixpost) | MIT | 内容日历、发布队列、媒体库和账号管理 |
| [chatwoot/chatwoot](https://github.com/chatwoot/chatwoot) | MIT（部分企业目录另有许可） | 评论/会话收件箱的筛选、列表和上下文布局 |
| [umami-software/umami](https://github.com/umami-software/umami) | MIT | 分析页的筛选、指标与可钻取明细 |
| [gitroomhq/postiz-app](https://github.com/gitroomhq/postiz-app) | AGPL-3.0 | 社媒排程、渠道选择与分析工作流；仅作参考 |

项目上游基线、commit 和许可证核查说明见 [THIRD_PARTY.md](./THIRD_PARTY.md)。
