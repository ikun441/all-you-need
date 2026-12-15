import type { Capability, CapabilityId, PlatformDescriptor, PlatformId } from "./types.js";

const c = (state: Capability["state"], note: string, source?: string): Capability => ({ state, note, source });
const no = c("unsupported", "当前版本没有接入该能力");

export const platforms: PlatformDescriptor[] = [
  {
    id: "douyin", name: "抖音", shortName: "抖", color: "#25252b", connection: "not_connected", connector: "catbus (MIT) · douyin-cli (MIT) · OpenMediaCrawl (MIT)",
    capabilities: {
      collect_posts: c("supported", "上游支持搜索与作品采集；本项目尚未连接真实账号", "catbus / OpenMediaCrawl"),
      read_comments: c("supported", "上游支持评论读取", "catbus / OpenMediaCrawl"),
      publish_post: c("supported", "上游支持发布；待接入账号会话", "catbus / douyin-cli"),
      post_comment: c("supported", "MIT 上游实现顶层评论；本项目尚未接入真实账号", "catbus / douyin-cli"),
      reply_comment: c("supported", "MIT 上游实现按评论 ID 回复；本项目尚未接入真实账号", "catbus / douyin-cli"),
      send_message: no,
    },
  },
  {
    id: "xiaohongshu", name: "小红书", shortName: "红", color: "#e94b65", connection: "not_connected", connector: "catbus (MIT, 读取) · xiaohongshu-mcp (Apache-2.0, 写入)",
    capabilities: {
      collect_posts: c("supported", "支持搜索、笔记和作者数据采集", "catbus / OpenMediaCrawl"),
      read_comments: c("partial", "catbus 支持评论列表/回复读取；MCP 项目也有相关能力", "catbus / xiaohongshu-mcp"),
      publish_post: c("supported", "上游支持发布笔记；本项目尚未连接登录态", "xiaohongshu-mcp"),
      post_comment: c("supported", "Apache-2.0 MCP 上游实现；MIT 优先方案尚无写入实现", "xiaohongshu-mcp (Apache-2.0)"),
      reply_comment: c("supported", "Apache-2.0 MCP 上游实现；MIT 优先方案尚无写入实现", "xiaohongshu-mcp (Apache-2.0)"),
      send_message: c("planned", "尚未建模私信能力"),
    },
  },
  {
    id: "bilibili", name: "哔哩哔哩", shortName: "B", color: "#00a1d6", connection: "not_connected", connector: "catbus (MIT) · OpenMediaCrawl (MIT) · BilibiliApis (未声明许可)",
    capabilities: {
      collect_posts: c("supported", "支持视频、用户与评论采集", "catbus / OpenMediaCrawl"),
      read_comments: c("supported", "支持读取评论和回复", "catbus / OpenMediaCrawl"),
      publish_post: c("supported", "上游支持投稿；本项目尚未连接账号", "catbus"),
      post_comment: c("partial", "catbus 有限制；动态图文等内容类型不可用", "catbus"),
      reply_comment: c("partial", "按内容类型有差异；需逐接口验证", "catbus"),
      send_message: no,
    },
  },
  {
    id: "wechat_channels", name: "视频号", shortName: "号", color: "#20a464", connection: "not_connected", connector: "wx_channel (MIT, 只读) · MatrixMedia (GPL-2.0, 仅参考)",
    capabilities: {
      collect_posts: c("reference_only", "MIT 项目可下载公开视频和读取账号内容；未接入", "wx_channel"),
      read_comments: c("reference_only", "MIT 项目可读取评论和分页回复；未接入", "wx_channel"),
      publish_post: c("research_required", "暂未发现适合纳入的 MIT 写入实现"),
      post_comment: c("research_required", "GPL 或未声明许可项目存在相关实现，但本项目尚未接入"),
      reply_comment: c("research_required", "GPL 或未声明许可项目存在相关实现，但本项目尚未接入"),
      send_message: no,
    },
  },
  {
    id: "kuaishou", name: "快手", shortName: "快", color: "#ff6b2c", connection: "not_connected", connector: "catbus / OpenMediaCrawl (MIT, 采集) · KwaiGrow-Assistant (MIT, 浏览器 PoC)",
    capabilities: {
      collect_posts: c("partial", "MIT 项目提供作品采集；本项目尚未接入", "catbus / OpenMediaCrawl"),
      read_comments: c("partial", "MIT 项目支持评论及部分回复读取", "catbus / OpenMediaCrawl"),
      publish_post: c("partial", "MIT 项目有部分发布能力；尚未接入账号", "catbus / OpenMediaCrawl"),
      post_comment: c("partial", "MIT 候选仅为 Playwright 浏览器驱动顶层评论 PoC，不是逆向接口适配器", "KwaiGrow-Assistant"),
      reply_comment: c("research_required", "MIT 候选未确认回复已有评论；MatrixMedia 仅作为 GPL 能力参考，本项目尚未接入", "KwaiGrow-Assistant / MatrixMedia (GPL-2.0)"),
      send_message: no,
    },
  },
  {
    id: "weibo", name: "微博", shortName: "微", color: "#e64b4b", connection: "not_connected", connector: "catbus / OpenMediaCrawl (MIT, 读) · node-modules/weibo (MIT, 旧 SDK)",
    capabilities: {
      collect_posts: c("supported", "MIT 上游支持搜索与内容采集；本项目尚未接入", "catbus / OpenMediaCrawl"),
      read_comments: c("partial", "MIT 上游仅能读取一级评论", "catbus / OpenMediaCrawl"),
      publish_post: c("research_required", "需确认当前可用接口与授权方式"),
      post_comment: c("research_required", "MIT SDK 文档对应 2011–2014 年官方 API；当前权限和端点未验证", "node-modules/weibo (MIT, legacy)"),
      reply_comment: c("research_required", "MIT SDK 有旧版回复方法；当前权限和端点未验证", "node-modules/weibo (MIT, legacy)"),
      send_message: no,
    },
  },
  {
    id: "xianyu", name: "闲鱼", shortName: "鱼", color: "#f1a530", connection: "not_connected", connector: "catbus (MIT, 商品/会话) · pyxianyu (MIT, 会话)",
    capabilities: {
      collect_posts: c("partial", "MIT 上游支持商品相关能力；不等同于公开帖子评论", "catbus"),
      read_comments: c("unsupported", "当前未找到可确认的公开帖子评论模型"),
      publish_post: c("partial", "MIT 上游实现商品发布；需单独验证接口与账号风险", "catbus"),
      post_comment: c("unsupported", "闲鱼公开评论接口未确认"),
      reply_comment: c("unsupported", "买家沟通应作为会话消息处理"),
      send_message: c("supported", "MIT 上游支持交易会话消息收发，应与公开评论分开", "catbus / pyxianyu"),
    },
  },
];

export function findPlatform(id: string): PlatformDescriptor | undefined {
  return platforms.find((platform) => platform.id === id);
}

export function capabilityFor(platformId: PlatformId, capabilityId: CapabilityId): Capability {
  const platform = findPlatform(platformId);
  if (!platform) throw new Error("Unknown platform: " + platformId);
  return platform.capabilities[capabilityId];
}
