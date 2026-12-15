import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "./store.js";
import { TaskService } from "./task-service.js";

test("task creation persists a demo-only record", () => {
  const store = new Store(":memory:");
  const service = new TaskService(store);
  const task = service.create({ platform: "douyin", kind: "comment", target: "video-1", text: "示例评论" });
  assert.equal(task.status, "dry_run");
  assert.equal(task.mode, "demo");
  assert.equal(store.listTasks()[0]?.id, task.id);
  store.close();
});

test("write tasks require content", () => {
  const store = new Store(":memory:");
  const service = new TaskService(store);
  assert.throws(() => service.create({ platform: "bilibili", kind: "reply" }), /请填写任务内容/);
  store.close();
});
