# Third-party sources

本文件记录 v0.0.1 调研和适配边界。当前版本没有复制任何上游源码，也没有启动真实平台连接器。版本号是调研时通过 GitHub API 读取的默认分支 HEAD 快照；完整 SHA 也由 Web API 返回，便于复核。GPL 项目已纳入研究范围，但仍需逐仓库、逐文件评估是否可合并；当前仅作独立参考。

| 项目 | 许可证 | 调研快照 | 在 all-you-need 中的状态 | 备注 |
| --- | --- | --- | --- |
| cv-cat/catbus | MIT | `bb994501` (2026-12-11) | 优先适配/协议参考 | README 另有仅学习研究声明，商用前确认 |
| CipherNoct/douyin-cli | MIT | `f9b73666` (2026-11-13) | 优先适配/评论写入参考 | 抖音评论和回复 |
| Tommyapi/OpenMediaCrawl | MIT | `cd69576e` (2026-11-01) | 优先适配/采集参考 | 复用前核查其引用来源和依赖 |
| nobiyou/wx_channel | MIT | `e73a2394` (2026-11-17) | 优先适配/视频号只读 | 未发现发评论实现 |
| DoLovya/pyxianyu | MIT | `6d666037` (2026-08-23) | 优先适配/交易会话 | 不代表公开评论 |
| niuhuoshan/KwaiGrow-Assistant | MIT | `7a0b2136` (2026-03-14) | 实验参考 | 浏览器自动化顶层评论 PoC |
| node-modules/weibo | MIT | `6c5c713f` (2014-02-08) | 旧接口参考 | 2011–2014 文档，当前端点未验证 |
| xpzouying/xiaohongshu-mcp | Apache-2.0 | `9aa83662` (2026-12-12) | 可选 sidecar | 需保留 Apache-2.0/NOTICE |
| hanliang97/MatrixMedia | GPL-2.0 | `f2064512` (2026-12-14) | 参考项目 | 仅作能力参考；不复制源码、不作为依赖。GPL-2.0-only 代码不能直接并入 GPL-3.0-or-later 项目 |
| cv-cat/BilibiliApis | 未声明许可证 | `0234d818` (2026-10-07) | 排除 | 不复制代码，优先用 catbus |
| DoLovya/xianyu-mcp-server | GitHub 未识别；README 声称 GPL-3.0 | `0c5ab058` (2026-08-24) | 参考项目 | 仅作交易会话接口参考；许可元数据待核验，不复制代码；不是公开评论 |

完整 SHA 见 `src/domain/sources.ts`；Web 项目卡片可直接打开对应 commit。许可证结论来自调研时各上游仓库的 LICENSE/GitHub license metadata；在发布前应重新核对上游版本和依赖树。

## 前端信息架构与交互参考

下列项目用于研究内容排程、统一收件箱和分析页的信息层次。本项目只参考页面结构与交互方式，没有复制它们的代码、图标或素材。

| 项目 | 许可证 / 范围 | 参考方向 |
| --- | --- | --- |
| inovector/mixpost | MIT | 内容日历、发布队列、媒体库和账号管理 |
| chatwoot/chatwoot | MIT（部分企业目录另有许可） | 统一收件箱的筛选、会话列表和上下文布局 |
| umami-software/umami | MIT | 分析页的筛选、指标和明细层次 |
| gitroomhq/postiz-app | AGPL-3.0 | 社媒排程、渠道选择和分析工作流；仅作参考 |
