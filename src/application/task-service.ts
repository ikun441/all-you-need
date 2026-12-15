import type { TaskInput, TaskKind, PlatformId } from "../domain/types.js";
import { findPlatform } from "../domain/platforms.js";
import { Store } from "./store.js";
import { z } from "zod";

const validKinds: TaskKind[] = ["collect", "publish", "comment", "reply", "message"];
const taskInputSchema = z.object({
  platform: z.string(),
  kind: z.string(),
  accountId: z.string().trim().max(100).optional(),
  target: z.string().max(8_192).optional(),
  commentId: z.string().max(1_024).optional(),
  text: z.string().max(100_000).optional(),
  title: z.string().max(1_024).optional(),
});

export class TaskValidationError extends Error {}

export class TaskService {
  constructor(private readonly store: Store) {}

  create(value: unknown) {
    const parsed = taskInputSchema.safeParse(value);
    if (!parsed.success) throw new TaskValidationError("请检查任务字段格式与长度。");
    const input = parsed.data;
    if (!findPlatform(input.platform)) throw new TaskValidationError("未知平台");
    if (!validKinds.includes(input.kind as TaskKind)) throw new TaskValidationError("未知任务类型");
    if (["comment", "reply", "message", "publish"].includes(input.kind) && !input.text?.trim() && !input.title?.trim()) {
      throw new TaskValidationError("请填写任务内容");
    }
    if (["comment", "reply", "message"].includes(input.kind) && !input.target?.trim()) {
      throw new TaskValidationError("请填写目标 ID");
    }
    if (input.kind === "reply" && !input.commentId?.trim()) {
      throw new TaskValidationError("回复评论需要填写评论 ID");
    }
    const normalized: TaskInput = {
      platform: input.platform as PlatformId,
      accountId: input.accountId || undefined,
      kind: input.kind as TaskKind,
      target: input.target?.trim() || undefined,
      commentId: input.commentId?.trim() || undefined,
      text: input.text?.trim() || undefined,
      title: input.title?.trim() || undefined,
    };
    return this.store.createTask(normalized);
  }
}
