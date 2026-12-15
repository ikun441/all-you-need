export const platformIds = ["douyin", "xiaohongshu", "bilibili", "wechat_channels", "kuaishou", "weibo", "xianyu"] as const;

export type PlatformId = (typeof platformIds)[number];
export type CapabilityId = "collect_posts" | "read_comments" | "publish_post" | "post_comment" | "reply_comment" | "send_message";
export type CapabilityState = "supported" | "partial" | "reference_only" | "planned" | "research_required" | "unsupported";
export type TaskKind = "collect" | "publish" | "comment" | "reply" | "message";
export type TaskStatus = "dry_run";

export interface Capability {
  state: CapabilityState;
  note: string;
  source?: string;
}

export interface PlatformDescriptor {
  id: PlatformId;
  name: string;
  shortName: string;
  color: string;
  connection: "not_connected";
  connector: string;
  capabilities: Record<CapabilityId, Capability>;
}

export interface TaskInput {
  platform: PlatformId;
  accountId?: string;
  kind: TaskKind;
  target?: string;
  commentId?: string;
  text?: string;
  title?: string;
}

export interface TaskRecord extends TaskInput {
  id: string;
  status: TaskStatus;
  mode: "demo";
  createdAt: string;
  note: string;
}
