import type { TaskInput, TaskKind, PlatformId } from "../domain/types.js";
import { findPlatform } from "../domain/platforms.js";
import { Store } from "./store.js";

const validKinds: TaskKind[] = ["collect", "publish", "comment", "reply", "message"];

export class TaskService {
  constructor(private readonly store: Store) {}

  create(input: { platform: string; kind: string; target?: string; commentId?: string; text?: string; title?: string }) {
    if (!findPlatform(input.platform)) throw new Error("未知平台");
    if (!validKinds.includes(input.kind as TaskKind)) throw new Error("未知任务类型");
    if (["comment", "reply", "message", "publish"].includes(input.kind) && !input.text?.trim() && !input.title?.trim()) {
      throw new Error("请填写任务内容");
    }
    if (["comment", "reply", "message"].includes(input.kind) && !input.target?.trim()) {
      throw new Error("请填写目标 ID");
    }
    if (input.kind === "reply" && !input.commentId?.trim()) {
      throw new Error("回复评论需要填写评论 ID");
    }
    const normalized: TaskInput = {
      platform: input.platform as PlatformId,
      kind: input.kind as TaskKind,
      target: input.target?.trim() || undefined,
      commentId: input.commentId?.trim() || undefined,
      text: input.text?.trim() || undefined,
      title: input.title?.trim() || undefined,
    };
    return this.store.createTask(normalized);
  }
}
