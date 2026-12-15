# Third-party sources

本文件记录 v0.0.1 调研和适配边界。当前版本没有复制任何上游源码，也没有启动真实平台连接器。版本号是调研时通过 GitHub API 读取的默认分支 HEAD 快照；完整 SHA 也由 Web API 返回，便于复核。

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
| hanliang97/MatrixMedia | GPL-2.0 | `f2064512` (2026-12-14) | 排除 | 不复制、不作为依赖 |
| cv-cat/BilibiliApis | 未声明许可证 | `0234d818` (2026-10-07) | 排除 | 不复制代码，优先用 catbus |
| DoLovya/xianyu-mcp-server | GitHub 未识别；README 声称 GPL-3.0 | `0c5ab058` (2026-08-24) | 排除 | 交易消息 MCP，不是公开评论 |

完整 SHA 见 `src/domain/sources.ts`；Web 项目卡片可直接打开对应 commit。许可证结论来自调研时各上游仓库的 LICENSE/GitHub license metadata；在发布前应重新核对上游版本和依赖树。
