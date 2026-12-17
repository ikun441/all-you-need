# 第三方项目与运行时清单

本项目将 Catbus CLI 作为主运行依赖，并把 ATP、小红书 sidecar 与 pyxianyu 作为隔离补充运行时。平台连接页同时展示运行依赖、sidecar、MIT 参考和仅参考项目，不能把参考项目描述当成已经接入的能力。

## 当前运行依赖

| 包 | 固定版本 | 许可证 | 用途 | 安装来源 |
| --- | --- | --- | --- | --- |
| [catbus-cli](https://github.com/cv-cat/catbus) | 0.3.0 | MIT（npm 元数据） | 六个平台的认证与已注册命令执行 | npm registry，锁定在 `package-lock.json` |
| [atp](https://github.com/WindustH/atp) | 固定 commit `adfb90b477a79b677414eb2c1fcae4792cebc325` | MIT | 微博扫码补充、微博/快手评论与回复、B 站消息、闲鱼搜索；微博 Cookie 最终导入 Catbus | `npm run setup:atp`，编译到被忽略的 `.local-tools/bin/atp` |
| [xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp) | v2.8.0 | Apache-2.0 | 小红书评论与回复 sidecar；使用 Catbus 主站 Cookie，不改 Catbus 源码 | `npm run setup:xhs`，SHA-256 固定并校验 |
| [pyxianyu](https://github.com/DoLovya/pyxianyu) | 固定 commit `6d666037df8d007443c0d8a83df0b928b57d9a0b` | MIT | 闲鱼会话消息 sidecar；仅在 Catbus 无法映射 `recipientId + itemId` 时补充，且仅支持同时提供这两个字段 | `npm run setup:pyxianyu`，固定 Python 3.13 虚拟环境 `.local-tools/pyxianyu-venv` |

本项目调用 Catbus 子进程，不修改 Catbus 源码。Catbus README 还包含用途说明；MIT 许可证与该说明对使用目的的表述并不完全一致，商用前应向上游确认。认证信息通过 Catbus CLI 保存到其本机目录，不以应用层加密方式保存。

## 调研与接口参考

下表仅记录先前调研结果，不代表当前已重新核对目标 commit 的许可证，也不表示代码或二进制已被引入本项目。正式集成前需检查对应 commit 的 LICENSE、NOTICE、文件头声明、传递依赖和代码来源。

| 项目 | 仓库 | 记录许可证 | 当前处理 | 参考能力 |
| --- | --- | --- | --- | --- |
| douyin-cli | [CipherNoct/douyin-cli](https://github.com/CipherNoct/douyin-cli) | MIT | 仅参考 | 抖音评论读取、顶层评论和回复 |
| OpenMediaCrawl | [Tommyapi/OpenMediaCrawl](https://github.com/Tommyapi/OpenMediaCrawl) | MIT | 仅参考 | 多平台采集与评论读取；需复核代码来源 |
| wx_channel | [nobiyou/wx_channel](https://github.com/nobiyou/wx_channel) | MIT | 仅参考 | 视频号采集与评论读取 |
| KwaiGrow-Assistant | [niuhuoshan/KwaiGrow-Assistant](https://github.com/niuhuoshan/KwaiGrow-Assistant) | MIT | 仅参考 | 快手浏览器自动化 PoC |
| ATP | [WindustH/atp](https://github.com/WindustH/atp) | MIT | 已接入运行 sidecar | 微博扫码补充、微博/快手评论与回复、B 站消息、闲鱼搜索 |
| DMBox | [Yipalex/dm-box](https://github.com/Yipalex/dm-box) | MIT | 仅参考 | 微博私信只读备份 |
| pyxianyu | [DoLovya/pyxianyu](https://github.com/DoLovya/pyxianyu) | MIT | 已接入运行 sidecar | 闲鱼商品与交易会话消息；仅支持 `recipientId + itemId`，真实账号调用仍需单独验证 |
| xiaohongshu-mcp | [xpzouying/xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp) | Apache-2.0 | 已接入运行 sidecar | 小红书评论、回复；真实平台调用仍需单独验证 |
| xhs-mcp | [Algovate/xhs-mcp](https://github.com/Algovate/xhs-mcp) | MIT | 仅参考 | 搜索、详情、一级评论和发布；来源声明需复核 |
| MatrixMedia | [hanliang97/MatrixMedia](https://github.com/hanliang97/MatrixMedia) | GPL-2.0 | 仅能力参考 | 抖音、视频号、快手评论能力边界；未复制源码 |
| BilibiliApis | [cv-cat/BilibiliApis](https://github.com/cv-cat/BilibiliApis) | 未声明 | 排除 | 无明确许可，不复制代码 |
| xianyu-mcp-server | [DoLovya/xianyu-mcp-server](https://github.com/DoLovya/xianyu-mcp-server) | README 声称 GPL-3.0；GitHub 元数据待核验 | 仅参考 | 闲鱼交易会话消息 |

## 能力判定口径

工作台平台连接页中的静态参考能力用于定位候选项目。运行时能力由 Catbus registry、ATP 子命令检测、小红书 sidecar 文件可用性和 pyxianyu Python 环境导入检查动态计算；真正启动小红书动作时还会执行 sidecar `/health` 检查。pyxianyu 只在 Catbus 无法映射闲鱼消息的 `recipientId + itemId` 商品上下文时作为条件回退。状态为“命令已注册”或“适配器已接入”时，表示本机路由和参数映射存在；它不等于通过真实登录账号验证了网络请求或写入。端到端验证需要对每个平台和每种动作单独留痕。

## 当前任务路由

| 平台 | Catbus 主路由 | 补充路由 | 当前边界 |
| --- | --- | --- | --- |
| 抖音 | 五类任务按 Catbus registry | — | 尚未真实账号实测 |
| 小红书 | 采集、发布、消息等 Catbus 已注册命令 | 评论、回复 → xiaohongshu-mcp | sidecar 需主站 Cookie；尚未真实账号实测 |
| 哔哩哔哩 | Catbus 已注册任务 | 消息 → ATP | 尚未真实账号实测 |
| 快手 | Catbus 已注册任务 | 评论、回复 → ATP | ATP 子命令按本机构建检测；尚未真实账号实测 |
| 微博 | Catbus 已注册任务 | 扫码补充、评论、回复 → ATP | ATP 登录态最终导入 Catbus；尚未真实账号实测 |
| 闲鱼 | 发布、消息基础命令等 Catbus 已注册命令 | 采集 → ATP；商品上下文消息（Catbus 无法映射 `recipientId + itemId` 时）→ pyxianyu | pyxianyu 仅支持同时提供 `recipientId + itemId`；两者均需 Catbus 闲鱼会话；尚未真实账号实测 |
| 视频号 | — | — | 五类任务当前未接入 |
