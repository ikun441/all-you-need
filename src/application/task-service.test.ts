import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "./store.js";
import { TaskService } from "./task-service.js";
import { TaskValidationError } from "./task-service.js";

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

test("optional account association persists without changing dry-run behavior", () => {
  const store = new Store(":memory:");
  try {
    const service = new TaskService(store);
    const assigned = service.create({ platform: "douyin", accountId: " account-1 ", kind: "reply", target: "video-1", commentId: "comment-1", text: "回复草稿" });
    const unassigned = service.create({ platform: "douyin", kind: "collect" });
    const records = store.listTasks();
    assert.equal(records.find((task) => task.id === assigned.id)?.accountId, "account-1");
    assert.equal(records.find((task) => task.id === unassigned.id)?.accountId, undefined);
    assert.equal(assigned.status, "dry_run");
  } finally { store.close(); }
});

test("malformed task input fails with validation errors instead of runtime details", () => {
  const store = new Store(":memory:");
  try {
    const service = new TaskService(store);
    for (const input of [null, [], { platform: "douyin", kind: "comment", text: 42 }, { platform: "douyin", kind: "collect", accountId: 123 }]) {
      assert.throws(() => service.create(input), TaskValidationError);
    }
    assert.equal(store.countTasks(), 0);
  } finally { store.close(); }
});
