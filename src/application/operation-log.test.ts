import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OperationLog, operationSummaries, type OperationLogInput } from "./operation-log.js";

function withLog(run: (log: OperationLog, directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "ayn-operations-"));
  const log = new OperationLog(directory);
  try { run(log, directory); } finally { log.close(); rmSync(directory, { recursive: true, force: true }); }
}

test("operation log persists metadata and filters by platform, status, and account", () => {
  withLog((log, directory) => {
    const accountId = "account-test-1";
    const first = log.append({ action: "account.create", platform: "douyin", accountId, status: "success", summary: operationSummaries.accountCreated });
    log.append({ action: "task.create", platform: "douyin", accountId, status: "failure", summary: operationSummaries.demoTaskCreateFailed });
    log.append({ action: "task.create", platform: "weibo", status: "success", summary: operationSummaries.demoTaskCreated });

    assert.equal(log.list({ limit: 10 }).length, 3);
    assert.deepEqual(log.list({ limit: 10, platform: "douyin", status: "failure", accountId }).map(({ action, platform, accountId: found, status }) => ({ action, platform, accountId: found, status })), [
      { action: "task.create", platform: "douyin", accountId, status: "failure" },
    ]);
    assert.equal(log.list({ limit: 10, platform: "weibo" })[0]?.summary, operationSummaries.demoTaskCreated);

    const reopened = new OperationLog(directory);
    try { assert.ok(reopened.list({ limit: 10, accountId }).some((item) => item.id === first.id)); } finally { reopened.close(); }
  });
});

test("operation log rejects unapproved actions and summaries", () => {
  withLog((log) => {
    assert.throws(() => log.append({ action: "account.create", status: "success", summary: "cookie=private-session" } as unknown as OperationLogInput), /Invalid operation log metadata/);
    assert.throws(() => log.append({ action: "task.create attacker-content", status: "failure", summary: operationSummaries.demoTaskCreateFailed } as unknown as OperationLogInput), /Invalid operation log metadata/);
    assert.equal(log.list({ limit: 10 }).length, 0);
  });
});
