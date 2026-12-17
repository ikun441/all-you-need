# all-you-need

`all-you-need` 是面向国内内容平台的本地运营工作台，提供账号管理、任务与分发、操作日志、平台能力检测以及 Web 和 MCP 接口。Catbus CLI 负责统一账号认证和主任务运行时；ATP 与小红书 sidecar 作为隔离补充驱动接入。平台命令是否已注册、真实账号是否完成验证、动作是否经过真实账号调用验证，分别记录。

当前版本：**v0.0.1**。代码在重建后的首个可运行阶段；不要把命令目录检测当成真实平台调用成功。

## 环境与运行

需要 Node.js `>=22.22.2`。在仓库根目录执行：

```sh
npm install
npm run dev
```

默认打开 <http://127.0.0.1:3417>。前端文件变更会自动刷新浏览器；服务使用同一个进程提供静态页面、Web API 和可选的 HTTP MCP。使用 `Ctrl+C` 停止。可用 `HOST` 和 `PORT` 环境变量修改 Web 监听地址。

Catbus 由固定版本 npm 依赖 `catbus-cli@0.3.0` 提供。ATP 和小红书 sidecar 由 `npm run setup` 安装到被忽略的 `.local-tools/` 目录；闲鱼会话消息的 pyxianyu sidecar 使用 `npm run setup:pyxianyu` 单独安装到固定的 Python 3.13 虚拟环境。版本、提交和 SHA-256 由安装脚本固定。可通过 `CATBUS_BIN`、`ATP_BIN`、`XHS_MCP_BIN` 指向兼容的本机可执行文件。Node、Catbus 和补充驱动的版本要求以 `package.json`、安装脚本及本机检测结果为准。

## 账号凭证

新账号必须先提交 Cookie，再完成 Catbus 扫码登录。工作台只有在两项会话都在线且账号 ID 匹配时才把账号标记为可调用；每次执行任务前会再次查询 Catbus 的在线状态。视频号当前未注册在 Catbus，暂时不能通过这一套流程接入。

Cookie 和扫码会话凭证统一由 Catbus 写入其本机凭证目录；本项目不读取或回显凭证正文。微博在 Catbus 没有完整二维码交换时，可由 ATP 临时完成扫码并把 Cookie 导入 Catbus，临时 ATP 目录随后清理。小红书评论/回复 sidecar 只接收 Catbus 主站 Cookie，并在动作前检查 sidecar 登录状态。当前 Catbus 本机实现使用目录权限 `0700`、文件权限 `0600`，该凭证文件并非应用层加密存储。工作台账号元数据、任务、操作日志和 MCP 配置保存在忽略跟踪的 `data/runtime.json` 中，目录为 `0700`、文件为 `0600`。

## 任务与分发

统一任务类型为：采集、发布、发表评论、回复评论和发送会话消息。任务先保存为本地记录，执行时需要用户在 Web 页面确认，MCP 调用也必须传 `confirmed=true`。采集参数包含搜索词、搜索时间和目标总采集条数；后端会根据当前 Catbus 命令帮助及补充驱动校验时间范围、字段和平台能力。`executionInterval` 是同一任务两次执行尝试的最短冷却时间，支持秒数或 `s/m/h`，由服务在下一次执行前强制检查，不代表后台周期调度。

平台能力以 Web 工作台和 `list_platforms` MCP 工具的动态路由结果为准。当前主路由是 Catbus；ATP 补充微博/快手评论与回复、B 站消息、闲鱼搜索；小红书 sidecar 补充小红书评论与回复；pyxianyu 仅在 Catbus 无法映射“收件人 + 商品”上下文时补充闲鱼会话消息。目录显示“命令已注册”或“适配器已接入”只证明本机路由和参数映射存在，不代表登录账号上的真实请求已经成功。视频号五类任务当前未接入；平台连接页的其他 GitHub 项目仍是参考来源，不会被当作可执行适配器。

## API 与 MCP

Web API 位于 `/api`，包括 `/api/health`、`/api/platforms`、`/api/accounts`、`/api/tasks`、`/api/logs`、`/api/dependencies`、`/api/verification` 和 `/api/mcp/settings`。Cookie、扫码、账号重命名和删除等账号路由见 `server/http.mjs`。账号凭证不会出现在读取账号的 API 响应中；包含 HTTP MCP Bearer token 的设置接口只能从本机 loopback 管理。

本机 Agent 可在项目目录运行 `npm run mcp:stdio` 启动 stdio MCP；它连接 `http://127.0.0.1:3417`，可通过 `ALL_YOU_NEED_API_URL` 指向其他工作台地址。工具包含 `list_platforms`、`list_accounts`、`get_account`、`list_tasks`、`list_operation_logs`、`create_task` 和 `execute_task`。HTTP 与 stdio MCP 共用一份工具 schema；五类任务的条件必填字段由 schema 和后端契约校验。stdio 能读取自定义 API URL 的嵌套错误信息。MCP 页面可配置带 Bearer 令牌的 HTTP MCP 监听地址、端口和路径。跨设备监听需要选择局域网地址并配置访问令牌。

工作台侧栏的“我的 Agent”提供本机系统问答、隔离文件区和固定命令清单。可上传不超过 8 MiB 的 TXT、Markdown、JSON、CSV、日志、PDF、图片或 ZIP 文件；Agent 输出可保存为 TXT、Markdown、JSON 或 CSV。终端页面每次运行前都会展示固定命令及参数，并要求用户明确确认。该 Agent 当前只根据本机工作台状态回答，不连接外部生成式模型，也不提供任意 Shell。`/api/agent/*` 路由只接受 loopback 客户端；Web 服务即使绑定局域网，该工作区文件和命令功能仍仅限本机。

## 依赖与上游项目

Catbus、ATP、小红书 sidecar 和 pyxianyu 的当前状态可在依赖管理页和 `/api/dependencies` 查看。Catbus 固定在 `package-lock.json`；ATP 固定到 MIT commit `adfb90b477a79b677414eb2c1fcae4792cebc325`，小红书 sidecar 固定到 Apache-2.0 `v2.8.0` 并校验 SHA-256。平台连接页面列出的其他 GitHub 仓库仍为调研/接口参考；清单见 [THIRD_PARTY.md](THIRD_PARTY.md)。本项目不修改 Catbus 本体，也不复制无许可证源码。

## 开发检查与进度

```sh
npm run check
```

持续开发记录见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)，逐项验收与平台实测记录见 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。真实扫码和账号操作需使用者自己的平台账号完成；当前不会以静态命令目录结果宣称平台已通过端到端验证。

## 用途与许可

本项目仅供学习和研究参考，禁止将其用于违法犯罪或违反平台规则的行为。使用者应自行遵守适用法律、平台规则及上游项目许可；作者不对不合规使用造成的影响承担责任。

本项目以 GNU GPL v3 或更高版本（GPL-3.0-or-later）发布，详见 [LICENSE](LICENSE)。用途声明不替代许可证文本，也不能扩大上游项目授予的权利。
