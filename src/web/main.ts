import express from "express";
import { watch } from "node:fs";
import { extname, resolve } from "node:path";
import { platforms } from "../domain/platforms.js";
import { platformIds, type PlatformId } from "../domain/types.js";
import { demoComments } from "../application/demo-data.js";
import { Store } from "../application/store.js";
import { TaskService, TaskValidationError } from "../application/task-service.js";
import { sourceProjects } from "../domain/sources.js";
import { AccountStore, AccountValidationError } from "../application/account-store.js";
import { OperationLog, operationSummaries, type OperationLogInput } from "../application/operation-log.js";

const app = express();
const store = new Store();
const tasks = new TaskService(store);
const accounts = new AccountStore();
const operationLog = new OperationLog();
const port = Number(process.env.PORT ?? 3417);
const publicDir = resolve("public");
const devReloadEnabled = process.env.AYN_DEV_RELOAD === "1";

function appendOperation(input: OperationLogInput): void {
  try { operationLog.append(input); } catch { console.error("operation log write failed"); }
}

function knownPlatform(value: unknown): PlatformId | undefined {
  return typeof value === "string" && platformIds.includes(value as PlatformId) ? value as PlatformId : undefined;
}

function accountActionForRequest(method: string): "account.create" | "account.delete" | undefined {
  if (method === "POST") return "account.create";
  if (method === "DELETE") return "account.delete";
  return undefined;
}

function validateTaskAccountAssociation(value: unknown): { id: string; platform: PlatformId } | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const body = value as Record<string, unknown>;
  if (body.accountId === undefined || body.accountId === null || body.accountId === "") return undefined;
  if (typeof body.accountId !== "string") throw new TaskValidationError("请检查任务字段格式与长度。");
  const id = body.accountId.trim();
  if (!id) return undefined;
  const account = accounts.getAccount(id);
  if (!account) throw new TaskValidationError("所选账号不存在。");
  if (body.platform !== account.platform) throw new TaskValidationError("所选账号与任务平台不一致。");
  return { id, platform: account.platform };
}

app.use("/api/v1/accounts", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    const origin = req.get("origin");
    const expectedOrigin = req.protocol + "://" + req.get("host");
    const localHost = ["127.0.0.1", "localhost", "[::1]"].includes(req.hostname);
    if (!localHost || req.get("sec-fetch-site") === "cross-site" || (origin && origin !== expectedOrigin)) {
      const action = accountActionForRequest(req.method);
      if (action) appendOperation({ action, status: "failure", summary: action === "account.create" ? operationSummaries.accountCreateFailed : operationSummaries.accountDeleteFailed });
      return res.status(403).json({ error: "账号信息仅允许由本地同源页面修改。" });
    }
    if (req.method !== "DELETE" && !req.is("application/json")) {
      const action = accountActionForRequest(req.method);
      if (action) appendOperation({ action, status: "failure", summary: action === "account.create" ? operationSummaries.accountCreateFailed : operationSummaries.accountDeleteFailed });
      return res.status(415).json({ error: "请使用 JSON 提交账号信息。" });
    }
  }
  next();
});
app.use(express.json({ limit: "128kb" }));
app.get("/__dev/client.js", (_req, res) => {
  if (!devReloadEnabled) return res.status(204).end();
  res.type("application/javascript").send('const events = new EventSource("/__dev/events"); let hasConnected = false; events.addEventListener("open", () => { if (hasConnected) window.location.reload(); else hasConnected = true; }); events.addEventListener("reload", () => window.location.reload());');
});
if (devReloadEnabled) {
  const clients = new Set<import("express").Response>();
  app.get("/__dev/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    res.write("retry: 1000\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
  });
  const watcher = watch(publicDir, { recursive: false }, (_event, filename) => {
    if (filename && ![".html", ".js", ".css"].includes(extname(filename.toString()))) return;
    for (const client of clients) client.write("event: reload\ndata: changed\n\n");
  });
  watcher.on("error", (error) => console.error("dev reload watcher error:", error));
}
app.use(express.static(publicDir));
app.get("/api/v1/health", (_req, res) => res.json({ ok: true, version: "0.0.1", mode: "demo" }));
app.get("/api/v1/platforms", (_req, res) => res.json({ platforms }));
app.get("/api/v1/sources", (_req, res) => res.json({ sources: sourceProjects }));
app.get("/api/v1/comments", (_req, res) => res.json({ mode: "demo", comments: demoComments }));
app.get("/api/v1/tasks", (_req, res) => res.json({ tasks: store.listTasks() }));
app.get("/api/v1/accounts", (_req, res) => res.json({ accounts: accounts.list() }));
app.post("/api/v1/accounts", (req, res) => {
  const platform = knownPlatform(req.body?.platform);
  try {
    const account = accounts.create(req.body);
    appendOperation({ action: "account.create", platform: account.platform, accountId: account.id, status: "success", summary: operationSummaries.accountCreated });
    res.status(201).json({ account });
  } catch (error) {
    const invalid = error instanceof AccountValidationError;
    appendOperation({ action: "account.create", ...(platform ? { platform } : {}), status: "failure", summary: operationSummaries.accountCreateFailed });
    res.status(invalid ? 400 : 500).json({ error: invalid ? error.message : "账号保存失败，请检查本地存储权限。" });
  }
});
app.delete("/api/v1/accounts/:id", (req, res) => {
  try {
    const account = accounts.getAccount(req.params.id);
    if (!accounts.delete(req.params.id)) {
      appendOperation({ action: "account.delete", status: "failure", summary: operationSummaries.accountDeleteFailed });
      return res.status(404).json({ error: "账号不存在。" });
    }
    appendOperation({ action: "account.delete", ...(account ? { platform: account.platform, accountId: account.id } : {}), status: "success", summary: operationSummaries.accountDeleted });
    res.status(204).end();
  } catch {
    appendOperation({ action: "account.delete", status: "failure", summary: operationSummaries.accountDeleteFailed });
    res.status(500).json({ error: "账号删除失败，请稍后再试。" });
  }
});
app.get("/api/v1/logs", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const rawLimit = req.query.limit;
  const limit = rawLimit === undefined ? 50 : typeof rawLimit === "string" && /^\d+$/.test(rawLimit) ? Number(rawLimit) : NaN;
  const rawPlatform = req.query.platform;
  const platform = rawPlatform === undefined ? undefined : knownPlatform(rawPlatform);
  const rawStatus = req.query.status;
  const status = rawStatus === "success" || rawStatus === "failure" ? rawStatus : undefined;
  const rawAccountId = req.query.accountId;
  const accountId = typeof rawAccountId === "string" ? rawAccountId.trim() : undefined;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200 || (rawPlatform !== undefined && !platform) || (rawStatus !== undefined && !status) || (rawAccountId !== undefined && (accountId === undefined || !accountId || accountId.length > 100))) {
    return res.status(400).json({ error: "日志筛选条件无效；limit 应为 1–200，且平台、状态和账号 ID 需为有效值。" });
  }
  try {
    res.json({ logs: operationLog.list({ limit, ...(platform ? { platform } : {}), ...(status ? { status } : {}), ...(accountId ? { accountId } : {}) }) });
  } catch {
    res.status(500).json({ error: "操作日志暂时不可读取。" });
  }
});
app.get("/api/v1/overview", (_req, res) => res.json({
  mode: "demo",
  platformCount: platforms.length,
  connectedAccounts: 0,
  accountCount: accounts.count(),
  sourceRepos: sourceProjects.length,
  taskCount: store.countTasks(),
  openTasks: store.listTasks().filter((task) => task.status === "dry_run").length,
}));
app.post("/api/v1/tasks", (req, res) => {
  const platform = knownPlatform(req.body?.platform);
  const requestedAccount = typeof req.body?.accountId === "string" ? accounts.getAccount(req.body.accountId.trim()) : undefined;
  try {
    validateTaskAccountAssociation(req.body);
    const task = tasks.create(req.body ?? {});
    appendOperation({ action: "task.create", platform: task.platform, ...(task.accountId ? { accountId: task.accountId } : {}), status: "success", summary: operationSummaries.demoTaskCreated });
    res.status(201).json({ task });
  } catch (error) {
    appendOperation({ action: "task.create", ...(platform ? { platform } : {}), ...(requestedAccount ? { accountId: requestedAccount.id } : {}), status: "failure", summary: operationSummaries.demoTaskCreateFailed });
    const invalid = error instanceof TaskValidationError;
    res.status(invalid ? 400 : 500).json({ error: invalid ? error.message : "任务创建失败，请稍后再试。" });
  }
});
app.use("/api", (_req, res) => res.status(404).json({ error: "API 不存在；当前接口前缀为 /api/v1" }));
app.use(((error, req, res, _next) => {
  if (req.method === "POST" && req.path === "/api/v1/accounts") {
    appendOperation({ action: "account.create", status: "failure", summary: operationSummaries.accountCreateFailed });
  } else if (req.method === "POST" && req.path === "/api/v1/tasks") {
    appendOperation({ action: "task.create", status: "failure", summary: operationSummaries.demoTaskCreateFailed });
  }
  const status = (error as { status?: number }).status;
  res.status(status === 413 ? 413 : 400).json({ error: status === 413 ? "请求内容过大。" : "请求内容无法解析，请检查 JSON 格式。" });
}) as express.ErrorRequestHandler);

app.listen(port, "127.0.0.1", () => {
  console.error("all-you-need web ready at http://127.0.0.1:" + port + " (demo mode)");
});
