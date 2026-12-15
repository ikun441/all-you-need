import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { demoComments } from "../application/demo-data.js";
import { Store } from "../application/store.js";
import { TaskService } from "../application/task-service.js";
import { platforms } from "../domain/platforms.js";

const server = new McpServer({ name: "all-you-need", version: "0.0.1" });
const store = new Store();
const tasks = new TaskService(store);

server.registerTool("list_platform_capabilities", {
  title: "List platform capabilities",
  description: "列出平台的采集、发布、评论和会话能力，以及上游来源和接入状态。",
  inputSchema: {},
}, async () => ({ content: [{ type: "text", text: JSON.stringify(platforms, null, 2) }] }));

server.registerTool("list_recent_tasks", {
  title: "List recent tasks",
  description: "查看最近创建的 dry-run 任务。",
  inputSchema: { limit: z.number().int().min(1).max(100).optional() },
}, async ({ limit }) => ({ content: [{ type: "text", text: JSON.stringify(store.listTasks(limit ?? 20), null, 2) }] }));

server.registerTool("prepare_platform_action", {
  title: "Prepare platform action",
  description: "为平台发布、评论、回复、消息或采集创建 dry-run 草稿；不会连接或写入真实平台。",
  inputSchema: {
    platform: z.enum(["douyin", "xiaohongshu", "bilibili", "wechat_channels", "kuaishou", "weibo", "xianyu"]),
    kind: z.enum(["collect", "publish", "comment", "reply", "message"]),
    target: z.string().optional(),
    commentId: z.string().optional(),
    title: z.string().optional(),
    text: z.string().optional(),
  },
}, async (input) => {
  try {
    const task = tasks.create(input);
    return { content: [{ type: "text", text: JSON.stringify(task, null, 2) }] };
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "创建草稿失败" }] };
  }
});

server.registerTool("list_demo_comments", {
  title: "List demo comments",
  description: "查看用于界面和流程验证的模拟评论；不是平台实时数据。",
  inputSchema: {},
}, async () => ({ content: [{ type: "text", text: JSON.stringify({ mode: "demo", comments: demoComments }, null, 2) }] }));

await server.connect(new StdioServerTransport());
