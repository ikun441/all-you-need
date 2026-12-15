import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { AccountStore } from "../application/account-store.js";
import { demoComments } from "../application/demo-data.js";
import { OperationLog, operationSummaries } from "../application/operation-log.js";
import { Store } from "../application/store.js";
import { TaskService, TaskValidationError } from "../application/task-service.js";
import { platforms } from "../domain/platforms.js";

const server = new McpServer({ name: "all-you-need", version: "0.0.1" });
const store = new Store();
const accounts = new AccountStore();
const operationLog = new OperationLog();
const tasks = new TaskService(store);
const readOnlyAnnotations = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };

class AccountSelectionError extends Error {}

function appendOperationSafely(input: Parameters<OperationLog["append"]>[0]): void {
  try {
    operationLog.append(input);
  } catch {
    // Logging cannot change the result of an already saved task.
    console.error("Operation log write failed.");
  }
}

function safeAccountMetadata(account: ReturnType<AccountStore["getAccount"]>) {
  if (!account) return undefined;
  // Explicit allowlist: never expose imported session material or account notes.
  return {
    id: account.id,
    platform: account.platform,
    label: account.label,
    sessionType: account.sessionType,
    status: account.status,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

function safeOperationLog(entry: ReturnType<OperationLog["list"]>[number]) {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    action: entry.action,
    platform: entry.platform,
    accountId: entry.accountId,
    status: entry.status,
    summary: entry.summary,
  };
}

server.registerTool("list_platform_capabilities", {
  title: "List platform capabilities",
  description: "列出平台的采集、发布、评论和会话能力，以及上游来源和接入状态。",
  annotations: readOnlyAnnotations,
  inputSchema: {},
}, async () => ({ content: [{ type: "text", text: JSON.stringify(platforms, null, 2) }] }));

server.registerTool("list_recent_tasks", {
  title: "List recent tasks",
  description: "查看最近创建的 dry-run 任务。",
  annotations: readOnlyAnnotations,
  inputSchema: { limit: z.number().int().min(1).max(100).optional() },
}, async ({ limit }) => ({ content: [{ type: "text", text: JSON.stringify(store.listTasks(limit ?? 20), null, 2) }] }));

server.registerTool("list_accounts", {
  title: "List saved accounts",
  description: "按平台与状态查询本地保存的账号元数据，支持多平台、多账号矩阵管理。只返回账号标签和状态，不返回 Cookie、storageState、密文、密钥或备注。",
  annotations: readOnlyAnnotations,
  inputSchema: {
    platform: z.enum(["douyin", "xiaohongshu", "bilibili", "wechat_channels", "kuaishou", "weibo", "xianyu"]).optional(),
    status: z.enum(["unverified"]).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  },
}, async ({ platform, status, limit }) => {
  const filtered = accounts.list().filter((account) => (!platform || account.platform === platform) && (!status || account.status === status));
  const result = filtered.slice(0, limit ?? 100).map((account) => safeAccountMetadata(account));
  return { content: [{ type: "text", text: JSON.stringify({ accounts: result, count: result.length, total: filtered.length }, null, 2) }] };
});

server.registerTool("get_account", {
  title: "Get account metadata",
  description: "按账号 ID 查询单个本地账号的安全元数据，不读取或返回登录态、Cookie、storageState、密文、密钥或备注。",
  annotations: readOnlyAnnotations,
  inputSchema: { id: z.string().uuid() },
}, async ({ id }) => {
  const account = safeAccountMetadata(accounts.getAccount(id));
  if (!account) return { isError: true, content: [{ type: "text", text: "未找到该账号。" }] };
  return { content: [{ type: "text", text: JSON.stringify(account, null, 2) }] };
});

server.registerTool("list_operation_logs", {
  title: "List operation logs",
  description: "按平台、账号和结果筛选本地操作日志。只返回安全摘要，不包含 Cookie、storageState、密文、密钥、正文或请求原文。",
  annotations: readOnlyAnnotations,
  inputSchema: {
    platform: z.enum(["douyin", "xiaohongshu", "bilibili", "wechat_channels", "kuaishou", "weibo", "xianyu"]).optional(),
    accountId: z.string().uuid().optional(),
    status: z.enum(["success", "failure"]).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  },
}, async ({ platform, accountId, status, limit }) => {
  const logs = operationLog.list({ limit: limit ?? 100, platform, accountId, status }).map(safeOperationLog);
  return { content: [{ type: "text", text: JSON.stringify({ logs }, null, 2) }] };
});

server.registerTool("prepare_platform_action", {
  title: "Prepare platform action",
  description: "为平台发布、评论、回复、消息或采集创建 dry-run 草稿；不会连接或写入真实平台。",
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    platform: z.enum(["douyin", "xiaohongshu", "bilibili", "wechat_channels", "kuaishou", "weibo", "xianyu"]),
    kind: z.enum(["collect", "publish", "comment", "reply", "message"]),
    target: z.string().optional(),
    commentId: z.string().optional(),
    accountId: z.string().uuid().optional(),
    title: z.string().optional(),
    text: z.string().optional(),
  },
}, async (input) => {
  try {
    if (input.accountId) {
      const account = accounts.getAccount(input.accountId);
      if (!account) throw new AccountSelectionError("所选账号不存在。");
      if (account.platform !== input.platform) throw new AccountSelectionError("所选账号与任务平台不匹配。");
    }
    const task = tasks.create(input);
    appendOperationSafely({
      action: "mcp.task.create",
      platform: task.platform,
      accountId: task.accountId,
      status: "success",
      summary: operationSummaries.demoTaskCreated,
    });
    return { content: [{ type: "text", text: JSON.stringify(task, null, 2) }] };
  } catch (error) {
    appendOperationSafely({ action: "mcp.task.create", platform: input.platform, accountId: input.accountId, status: "failure", summary: operationSummaries.demoTaskCreateFailed });
    const message = error instanceof TaskValidationError || error instanceof AccountSelectionError ? error.message : "创建草稿失败，请检查本地存储。";
    return { isError: true, content: [{ type: "text", text: message }] };
  }
});

server.registerTool("list_demo_comments", {
  title: "List demo comments",
  description: "查看用于界面和流程验证的模拟评论；不是平台实时数据。",
  annotations: readOnlyAnnotations,
  inputSchema: {},
}, async () => ({ content: [{ type: "text", text: JSON.stringify({ mode: "demo", comments: demoComments }, null, 2) }] }));

await server.connect(new StdioServerTransport());
