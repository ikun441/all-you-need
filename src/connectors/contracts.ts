import type { CapabilityId, PlatformId } from "../domain/types.js";

export interface PageRequest {
  target: string;
  cursor?: string;
  limit?: number;
}

export interface NormalizedPost {
  platform: PlatformId;
  id: string;
  url?: string;
  authorId?: string;
  authorName?: string;
  title?: string;
  text?: string;
  createdAt?: string;
  stats?: { views?: number; likes?: number; comments?: number; shares?: number };
  raw?: unknown;
}

export interface NormalizedComment {
  platform: PlatformId;
  id: string;
  postId: string;
  parentId?: string;
  authorId?: string;
  authorName?: string;
  text: string;
  createdAt?: string;
  replyCount?: number;
  raw?: unknown;
}

export interface PageResult<T> {
  items: T[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface WriteResult<T> {
  accepted: boolean;
  item?: T;
  requestId?: string;
  warning?: string;
}

export type PlatformCommand =
  | { kind: "collect_posts"; request: PageRequest }
  | { kind: "read_comments"; request: PageRequest }
  | { kind: "publish_post"; request: { text: string; title?: string; media?: string[] } }
  | { kind: "post_comment"; request: { postId: string; text: string } }
  | { kind: "reply_comment"; request: { postId: string; commentId: string; text: string } }
  | { kind: "send_message"; request: { conversationId: string; text: string } };

export type PlatformCommandResult =
  | { kind: "collect_posts"; result: PageResult<NormalizedPost> }
  | { kind: "read_comments"; result: PageResult<NormalizedComment> }
  | { kind: "publish_post"; result: WriteResult<NormalizedPost> }
  | { kind: "post_comment"; result: WriteResult<NormalizedComment> }
  | { kind: "reply_comment"; result: WriteResult<NormalizedComment> }
  | { kind: "send_message"; result: WriteResult<{ conversationId: string; messageId?: string; text: string }> };

export interface ConnectorHealth {
  connected: boolean;
  checkedAt: string;
  detail?: string;
}

/**
 * Platform boundary for isolated providers (in-process adapters or external sidecars).
 * Implementations must advertise their capabilities before they can execute commands.
 */
export interface PlatformAdapter {
  readonly platform: PlatformId;
  readonly capabilities: ReadonlySet<CapabilityId>;
  health(): Promise<ConnectorHealth>;
  execute(command: PlatformCommand): Promise<PlatformCommandResult>;
}
