# 本机五类任务契约报告

生成时间：2026-12-17T18:25:26.502Z

只检查本机命令目录、参数帮助与统一契约，不登录、不采集、不发送。实时执行状态只来自本机已保存的真实执行证据。

| 平台 | 类型 | 提供方 | 运行时/命令可用 | 参数映射 | 条件回退 | 真实验证 | 实测提供方 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| douyin | collect | catbus | 是 | 通过 | — | 未实测 | — | item search |
| douyin | publish | catbus | 是 | 通过 | — | 未实测 | — | item publish |
| douyin | comment | catbus | 是 | 通过 | — | 未实测 | — | comment add |
| douyin | reply | catbus | 是 | 通过 | — | 未实测 | — | comment add |
| douyin | message | catbus | 是 | 通过 | — | 未实测 | — | msg send |
| xiaohongshu | collect | catbus | 是 | 通过 | — | 未实测 | — | item search |
| xiaohongshu | publish | catbus | 是 | 通过 | — | 未实测 | — | item publish |
| xiaohongshu | comment | xiaohongshu-mcp | 是 | 通过 | — | 未实测 | — | feeds comment |
| xiaohongshu | reply | xiaohongshu-mcp | 是 | 通过 | — | 未实测 | — | feeds comment/reply |
| xiaohongshu | message | catbus | 是 | 通过 | — | 未实测 | — | msg send |
| bilibili | collect | catbus | 是 | 通过 | — | 未实测 | — | item search |
| bilibili | publish | catbus | 是 | 通过 | — | 未实测 | — | item publish |
| bilibili | comment | catbus | 是 | 通过 | — | 未实测 | — | comment add |
| bilibili | reply | catbus | 是 | 通过 | — | 未实测 | — | comment add |
| bilibili | message | atp | 是 | 通过 | — | 未实测 | — | bilibili send |
| wechat_channels | collect | catbus | 否 | 未通过 | — | 未实测 | — | 视频号 当前未接入此任务能力：Catbus 当前未提供此命令 |
| wechat_channels | publish | catbus | 否 | 未通过 | — | 未实测 | — | 视频号 当前未接入此任务能力：Catbus 当前未提供此命令 |
| wechat_channels | comment | catbus | 否 | 未通过 | — | 未实测 | — | 视频号 当前未接入此任务能力：Catbus 当前未提供此命令 |
| wechat_channels | reply | catbus | 否 | 未通过 | — | 未实测 | — | 视频号 当前未接入此任务能力：Catbus 当前未提供此命令 |
| wechat_channels | message | catbus | 否 | 未通过 | — | 未实测 | — | 视频号 当前未接入此任务能力：Catbus 当前未提供此命令 |
| kuaishou | collect | catbus | 是 | 通过 | — | 未实测 | — | item search |
| kuaishou | publish | catbus | 是 | 通过 | — | 未实测 | — | item publish |
| kuaishou | comment | atp | 是 | 通过 | — | 未实测 | — | kuaishou comment |
| kuaishou | reply | atp | 是 | 通过 | — | 未实测 | — | kuaishou comment |
| kuaishou | message | catbus | 否 | 未通过 | — | 未实测 | — | 快手 当前未接入此任务能力：Catbus 当前未提供此命令 |
| weibo | collect | catbus | 是 | 通过 | — | 未实测 | — | item search |
| weibo | publish | catbus | 是 | 通过 | — | 未实测 | — | item publish |
| weibo | comment | atp | 是 | 通过 | — | 未实测 | — | weibo comment |
| weibo | reply | atp | 是 | 通过 | — | 未实测 | — | weibo comment |
| weibo | message | catbus | 否 | 未通过 | — | 未实测 | — | 微博 当前未接入此任务能力：Catbus 当前未提供此命令 |
| xianyu | collect | atp | 是 | 通过 | — | 未实测 | — | xianyu search |
| xianyu | publish | catbus | 是 | 通过 | — | 未实测 | — | item publish |
| xianyu | comment | catbus | 否 | 未通过 | — | 未实测 | — | 闲鱼 当前未接入此任务能力：Catbus 当前未提供此命令 |
| xianyu | reply | catbus | 否 | 未通过 | — | 未实测 | — | 闲鱼 当前未接入此任务能力：Catbus 当前未提供此命令 |
| xianyu | message | catbus | 是 | 通过 | pyxianyu（可用） | 未实测 | — | msg send |

账号 ready 数：{"douyin":0,"xiaohongshu":0,"bilibili":0,"wechat_channels":0,"kuaishou":0,"weibo":0,"xianyu":0}

真实账号数据和凭证不写入此报告。目录检测不会向平台采集或发送。
